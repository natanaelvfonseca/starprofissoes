import { FINANCIAL_TODAY_SQL, LIVE_FINANCIAL_INSTALLMENTS } from "@/lib/financial-due-sql";
import type { PoolClient } from "pg";
import {
  buildFinancialFilterSql,
  financialOrderSql,
  financialUnitSql,
  normalizeFinancialFilterOptions,
  parseFinancialFilters,
} from "@/lib/financial-filters";
import { assertFinancialSyncReady } from "@/lib/financial-unit-state";
import {
  createCaezClient,
  formatCaezDate,
  parseCaezDate,
  type CaezClass,
  type CaezFinancialTitle,
  type CaezStudent,
} from "@/lib/server/caez-client";
import { queryDb, withTransaction } from "@/lib/server/db";
import { decryptCaezToken, encryptCaezToken } from "@/lib/server/caez-token-crypto";
import { ensureFinancialSchema } from "@/lib/server/financial-schema";

const PROVIDER = "caez";
const DEFAULT_BASE_URL = "https://app.caezescola.com.br/api/";

type IntegrationRow = {
  id: string;
  unit_id: string;
  base_url: string;
  token_encrypted: string;
  active: boolean;
  sync_past_days: number;
  sync_future_days: number;
  last_sync_at: string | null;
  last_successful_sync_at: string | null;
  last_error: string | null;
};

type SyncCheckpoint = {
  phase?: "classes";
  classes?: Array<CaezClass>;
  classIndex?: number;
  leaseUntil?: string;
};

function safeInteger(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 3650 ? parsed : fallback;
}

function phone(values: unknown) {
  if (!Array.isArray(values)) return "";
  const first = values[0] as { ddd?: unknown; numero?: unknown } | undefined;
  return first ? `${String(first.ddd ?? "")}${String(first.numero ?? "")}`.replace(/\D/g, "") : "";
}

function email(values: unknown) {
  if (!Array.isArray(values)) return "";
  const first = values[0] as { email?: unknown } | undefined;
  return typeof first?.email === "string" ? first.email.trim() : "";
}

function documentDigits(value: unknown) {
  return typeof value === "string" ? value.replace(/\D/g, "") : "";
}

function amount(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function titleStatus(dueDate: string) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
    new Date(),
  );
  return dueDate > today ? "upcoming" : dueDate === today ? "due_today" : "overdue";
}

async function integrationForUnit(unitId: string) {
  await ensureFinancialSchema();
  const result = await queryDb<IntegrationRow>(
    `select id, unit_id, base_url, token_encrypted, active, sync_past_days, sync_future_days,
      last_sync_at::text, last_successful_sync_at::text, last_error
     from app_financial_integrations where unit_id=$1 and provider=$2 limit 1`,
    [unitId, PROVIDER],
  );
  return result.rows[0] ?? null;
}

export async function getFinancialIntegrationState(unitId: string) {
  await ensureFinancialSchema();
  const result = await queryDb<
    IntegrationRow & { students_count: number; installments_count: number }
  >(
    `select i.id,i.unit_id,i.base_url,i.token_encrypted,i.active,i.sync_past_days,i.sync_future_days,
      i.last_sync_at::text,i.last_successful_sync_at::text,i.last_error,
      (select count(*)::int from app_financial_students s where s.unit_id=i.unit_id) students_count,
      (select count(*)::int from app_financial_installments x where x.unit_id=i.unit_id) installments_count
     from app_financial_integrations i where i.unit_id=$1 and i.provider=$2 limit 1`,
    [unitId, PROVIDER],
  );
  const row = result.rows[0];
  if (!row)
    return {
      configured: false,
      active: false,
      syncPastDays: 730,
      syncFutureDays: 365,
      studentsCount: 0,
      installmentsCount: 0,
    };
  return {
    configured: Boolean(row.token_encrypted),
    active: row.active,
    syncPastDays: row.sync_past_days,
    syncFutureDays: row.sync_future_days,
    lastSyncAt: row.last_sync_at,
    lastSuccessfulSyncAt: row.last_successful_sync_at,
    lastError: row.last_error,
    studentsCount: row.students_count,
    installmentsCount: row.installments_count,
  };
}

export async function saveFinancialIntegration(unitId: string, body: Record<string, unknown>) {
  await ensureFinancialSchema();
  const token = typeof body.token === "string" ? body.token.trim() : "";
  const existing = await integrationForUnit(unitId);
  if (!token && !existing) throw new Error("Informe o token de integração CAEZ.");
  const encrypted = token ? encryptCaezToken(token) : existing!.token_encrypted;
  await queryDb(
    `insert into app_financial_integrations(unit_id,provider,base_url,token_encrypted,active,sync_past_days,sync_future_days)
     values($1,$2,$3,$4,$5,$6,$7)
     on conflict(unit_id,provider) do update set token_encrypted=excluded.token_encrypted,active=excluded.active,
       sync_past_days=excluded.sync_past_days,sync_future_days=excluded.sync_future_days,updated_at=now()`,
    [
      unitId,
      PROVIDER,
      DEFAULT_BASE_URL,
      encrypted,
      body.active !== false,
      safeInteger(body.syncPastDays, 730),
      safeInteger(body.syncFutureDays, 365),
    ],
  );
  return getFinancialIntegrationState(unitId);
}

export async function testFinancialIntegration(unitId: string, suppliedToken?: string) {
  const integration = await integrationForUnit(unitId);
  const token =
    suppliedToken?.trim() || (integration ? decryptCaezToken(integration.token_encrypted) : "");
  if (!token) throw new Error("Integração CAEZ não configurada.");
  const result = await createCaezClient(
    integration?.base_url ?? DEFAULT_BASE_URL,
    token,
  ).getClasses();
  return { ok: true, classesCount: result.data.length, totalReported: result.total };
}

export async function enqueueFinancialSync(unitId: string) {
  const integration = await integrationForUnit(unitId);
  assertFinancialSyncReady(integration);
  const result = await queryDb<{ id: string; status: string; created_at: string }>(
    `insert into app_financial_sync_runs(unit_id,provider,status) values($1,$2,'queued')
     on conflict(unit_id,provider) where status in ('queued','running') do nothing
     returning id,status,created_at::text`,
    [unitId, PROVIDER],
  );
  if (result.rows[0]) return result.rows[0];
  const current = await queryDb<{ id: string; status: string; created_at: string }>(
    `select id,status,created_at::text from app_financial_sync_runs where unit_id=$1 and provider=$2 and status in ('queued','running') limit 1`,
    [unitId, PROVIDER],
  );
  return current.rows[0];
}

export async function listFinancialSyncRuns(unitId: string) {
  await ensureFinancialSchema();
  const result = await queryDb(
    `select id,status,started_at::text,finished_at::text,classes_processed,students_processed,
      installments_found,lookup_not_found,errors_count,error_summary,created_at::text,
      case when jsonb_typeof(checkpoint->'classes')='array' then jsonb_array_length(checkpoint->'classes') else null end as classes_total
     from app_financial_sync_runs where unit_id=$1 order by created_at desc limit 10`,
    [unitId],
  );
  return result.rows;
}

async function acquireSyncRun(unitId?: string) {
  return withTransaction(async (client) => {
    const result = await client.query<{
      id: string;
      unit_id: string;
      status: string;
      checkpoint: SyncCheckpoint;
    }>(
      `select id,unit_id,status,checkpoint from app_financial_sync_runs
       where provider=$1 and ($2::uuid is null or unit_id=$2) and (status='queued' or (status='running' and coalesce((checkpoint->>'leaseUntil')::timestamptz,now()-interval '1 second') < now()))
       order by created_at asc for update skip locked limit 1`,
      [PROVIDER, unitId ?? null],
    );
    const run = result.rows[0];
    if (!run) return null;
    const checkpoint = {
      ...(run.checkpoint ?? {}),
      leaseUntil: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
    await client.query(
      `update app_financial_sync_runs set status='running',started_at=coalesce(started_at,now()),checkpoint=$2::jsonb where id=$1`,
      [run.id, JSON.stringify(checkpoint)],
    );
    return { ...run, checkpoint };
  });
}

async function upsertStudentAndEnrollment(
  client: PoolClient,
  unitId: string,
  student: CaezStudent,
) {
  const externalStudentId = String(student.codigo_aluno ?? "").trim();
  const externalEnrollmentId = String(student.codigo_matricula ?? "").trim();
  if (!externalStudentId || !externalEnrollmentId)
    throw new Error("Registro acadêmico do CAEZ sem identificadores.");
  const phones = Array.isArray(student.telefone_aluno) ? student.telefone_aluno : [];
  const studentResult = await client.query<{ id: string }>(
    `insert into app_financial_students(unit_id,external_student_id,full_name,cpf,phone,phone2,email,raw_payload)
     values($1,$2,$3,nullif($4,''),nullif($5,''),nullif($6,''),nullif($7,''),$8::jsonb)
     on conflict(unit_id,external_student_id) do update set full_name=excluded.full_name,cpf=excluded.cpf,
       phone=excluded.phone,phone2=excluded.phone2,email=excluded.email,raw_payload=excluded.raw_payload,last_synced_at=now(),updated_at=now()
     returning id`,
    [
      unitId,
      externalStudentId,
      String(student.nome_aluno ?? "Aluno CAEZ").trim(),
      documentDigits(student.cpf_aluno),
      phone(phones),
      phone(phones.slice(1)),
      email(student.email_aluno),
      JSON.stringify(student),
    ],
  );
  const enrollmentResult = await client.query<{ id: string }>(
    `insert into app_financial_enrollments(unit_id,student_id,external_enrollment_id,external_class_id,class_name,external_course_id,course_name,
       enrollment_date,start_date,end_date,raw_payload)
     values($1,$2,$3,nullif($4,''),nullif($5,''),nullif($6,''),nullif($7,''),$8,$9,$10,$11::jsonb)
     on conflict(unit_id,external_enrollment_id) do update set student_id=excluded.student_id,external_class_id=excluded.external_class_id,
       class_name=excluded.class_name,external_course_id=excluded.external_course_id,course_name=excluded.course_name,
       enrollment_date=excluded.enrollment_date,start_date=excluded.start_date,end_date=excluded.end_date,raw_payload=excluded.raw_payload,
       last_synced_at=now(),updated_at=now() returning id`,
    [
      unitId,
      studentResult.rows[0].id,
      externalEnrollmentId,
      String(student.codigo_turma ?? ""),
      String(student.nome_turma ?? ""),
      String(student.codigo_curso ?? ""),
      String(student.nome_curso ?? ""),
      parseCaezDate(student.data_matricula),
      parseCaezDate(student.data_inicio),
      parseCaezDate(student.data_termino),
      JSON.stringify(student),
    ],
  );
  return {
    studentId: studentResult.rows[0].id,
    enrollmentId: enrollmentResult.rows[0].id,
    externalEnrollmentId,
    cpf: documentDigits(student.cpf_aluno),
  };
}

async function upsertTitle(
  unitId: string,
  runId: string,
  studentId: string,
  fallbackEnrollmentId: string,
  title: CaezFinancialTitle,
) {
  const externalTitleId = String(title.codigo ?? "").trim();
  const dueDate = parseCaezDate(title.data_vencimento);
  if (!externalTitleId || !dueDate) throw new Error("Título CAEZ sem código ou vencimento válido.");
  const enrollmentExternal = String(title.codigo_matricula ?? "").trim();
  const enrollment = enrollmentExternal
    ? await queryDb<{ id: string }>(
        `select id from app_financial_enrollments where unit_id=$1 and external_enrollment_id=$2 limit 1`,
        [unitId, enrollmentExternal],
      )
    : null;
  await queryDb(
    `insert into app_financial_installments(unit_id,student_id,enrollment_id,external_title_id,due_date,original_amount,penalty_amount,
       interest_amount,total_amount,days_overdue,status,boleto_url,course_suspended,restriction_type,responsible_external_id,
       responsible_name,responsible_document,responsible_phone,responsible_email,last_seen_sync_run_id,raw_payload)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,nullif($12,''),$13,nullif($14,''),nullif($15,''),nullif($16,''),nullif($17,''),nullif($18,''),nullif($19,''),$20,$21::jsonb)
     on conflict(unit_id,external_title_id) do update set student_id=excluded.student_id,enrollment_id=excluded.enrollment_id,
       due_date=excluded.due_date,original_amount=excluded.original_amount,penalty_amount=excluded.penalty_amount,
       interest_amount=excluded.interest_amount,total_amount=excluded.total_amount,days_overdue=excluded.days_overdue,
       status=excluded.status,boleto_url=excluded.boleto_url,course_suspended=excluded.course_suspended,
       restriction_type=excluded.restriction_type,responsible_external_id=excluded.responsible_external_id,
       responsible_name=excluded.responsible_name,responsible_document=excluded.responsible_document,
       responsible_phone=excluded.responsible_phone,responsible_email=excluded.responsible_email,
       last_seen_at=now(),not_returned_at=null,last_seen_sync_run_id=excluded.last_seen_sync_run_id,raw_payload=excluded.raw_payload,updated_at=now()`,
    [
      unitId,
      studentId,
      enrollment?.rows[0]?.id ?? fallbackEnrollmentId,
      externalTitleId,
      dueDate,
      amount(title.valor_titulo),
      amount(title.valor_multa),
      amount(title.valor_juros),
      amount(title.valor_total),
      Number(title.dias_atraso ?? 0) || 0,
      titleStatus(dueDate),
      String(title.url_boleto ?? ""),
      title.indicador_curso_suspenso === true,
      String(title.tipo_restricao ?? ""),
      String(title.codigo_responsavel ?? ""),
      String(title.nome_responsavel ?? ""),
      documentDigits(title.cpf_cnpj_responsavel),
      phone(title.telefone_responsavel),
      email(title.email_responsavel),
      runId,
      JSON.stringify(title),
    ],
  );
}

async function processStudent(
  unitId: string,
  runId: string,
  integration: IntegrationRow,
  student: CaezStudent,
  start: string,
  end: string,
) {
  const record = await withTransaction((client) =>
    upsertStudentAndEnrollment(client, unitId, student),
  );
  if (!record.cpf) {
    await queryDb(
      `update app_financial_enrollments set financial_lookup_status='NO_DOCUMENT',last_financial_lookup_at=now(),updated_at=now() where id=$1`,
      [record.enrollmentId],
    );
    return { installments: 0, notFound: 0, error: false };
  }
  try {
    const titles = await createCaezClient(
      integration.base_url,
      decryptCaezToken(integration.token_encrypted),
    ).getFinancialTitles(record.cpf, start, end);
    for (const title of titles.data)
      await upsertTitle(unitId, runId, record.studentId, record.enrollmentId, title);
    const status = titles.data.length ? "FOUND" : "NOT_FOUND";
    await queryDb(
      `update app_financial_enrollments set financial_lookup_status=$2,last_financial_lookup_at=now(),updated_at=now() where id=$1`,
      [record.enrollmentId, status],
    );
    return { installments: titles.data.length, notFound: titles.data.length ? 0 : 1, error: false };
  } catch {
    await queryDb(
      `update app_financial_enrollments set financial_lookup_status='ERROR',last_financial_lookup_at=now(),updated_at=now() where id=$1`,
      [record.enrollmentId],
    );
    return { installments: 0, notFound: 0, error: true };
  }
}

async function mapLimited<T, R>(items: Array<T>, limit: number, mapper: (item: T) => Promise<R>) {
  const output: Array<R> = [];
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const index = cursor++;
        output[index] = await mapper(items[index]);
      }
    }),
  );
  return output;
}

export async function processNextFinancialSyncBatch(unitId?: string) {
  await ensureFinancialSchema();
  const run = await acquireSyncRun(unitId);
  if (!run) return { processed: false };
  const integration = await integrationForUnit(run.unit_id);
  if (!integration?.active) {
    await queryDb(
      `update app_financial_sync_runs set status='failed',finished_at=now(),error_summary='Integração CAEZ inativa.' where id=$1`,
      [run.id],
    );
    return { processed: true, completed: true, status: "failed" };
  }
  const heartbeat = setInterval(() => {
    void queryDb("update app_financial_sync_runs set checkpoint=jsonb_set(checkpoint, '{leaseUntil}',to_jsonb($2::text)) where id=$1 and status='running' and checkpoint->>'leaseUntil' is not null", [run.id,new Date(Date.now()+15*60_000).toISOString()]).catch(()=>console.error("[caez-sync] lease renewal failed"));
  },60_000);
  heartbeat.unref?.();
  try {
    const client = createCaezClient(
      integration.base_url,
      decryptCaezToken(integration.token_encrypted),
    );
    let checkpoint: SyncCheckpoint = run.checkpoint ?? {};
    if (!checkpoint.classes) {
      const classes = await client.getClasses();
      checkpoint = { phase: "classes", classes: classes.data, classIndex: 0 };
    }
    const classes = checkpoint.classes ?? [];
    const classIndex = checkpoint.classIndex ?? 0;
    if (classIndex >= classes.length) return finishSyncRun(run.id, run.unit_id);
    // Fetch three class rosters in parallel, then use a shared six-student
    // limit for the whole batch (not six per class).
    const batch = classes.slice(classIndex, classIndex + 3);
    const rosters = await Promise.all(batch.map(async (currentClass) => {
      const classId = String(currentClass?.codigo_turma ?? "");
      if (!classId) throw new Error("Turma CAEZ sem código.");
      const students = await client.getStudentsByClass(classId);
      return students.data.map(student => ({ ...currentClass, ...student }));
    }));
    const students = rosters.flat();
    const past = new Date();
    past.setDate(past.getDate() - integration.sync_past_days);
    const future = new Date();
    future.setDate(future.getDate() + integration.sync_future_days);
    // Students with the same document may appear in multiple classes. Keep
    // these lookups sequential to avoid concurrent updates to the same titles.
    const groups = new Map<string, CaezStudent[]>();
    for (const [index, student] of students.entries()) {
      const key = documentDigits(student.cpf_aluno) || String(student.codigo_aluno ?? index);
      const group = groups.get(key) ?? [];
      group.push(student);
      groups.set(key, group);
    }
    const groupedResults = await mapLimited([...groups.values()], 6, async (group) => {
      const results = [];
      for (const student of group) {
        results.push(await processStudent(
          run.unit_id, run.id, integration, student,
          formatCaezDate(past), formatCaezDate(future),
        ));
      }
      return results;
    });
    const results = groupedResults.flat();
    const counters = results.reduce(
      (sum, item) => ({
        installments: sum.installments + item.installments,
        notFound: sum.notFound + item.notFound,
        errors: sum.errors + Number(item.error),
      }),
      { installments: 0, notFound: 0, errors: 0 },
    );
    clearInterval(heartbeat);
    const nextIndex = classIndex + batch.length;
    const nextCheckpoint = { ...checkpoint, classIndex: nextIndex, leaseUntil: null };
    await queryDb(
      `update app_financial_sync_runs set checkpoint=$2::jsonb,classes_processed=classes_processed+$7,
       students_processed=students_processed+$3,installments_found=installments_found+$4,
       lookup_not_found=lookup_not_found+$5,errors_count=errors_count+$6 where id=$1`,
      [
        run.id,
        JSON.stringify(nextCheckpoint),
        students.length,
        counters.installments,
        counters.notFound,
        counters.errors,
        batch.length,
      ],
    );
    await queryDb(
      `update app_financial_integrations set last_sync_at=now(),updated_at=now() where unit_id=$1 and provider=$2`,
      [run.unit_id, PROVIDER],
    );
    if (nextIndex >= classes.length) return finishSyncRun(run.id, run.unit_id);
    return {
      processed: true,
      completed: false,
      runId: run.id,
      classIndex: nextIndex,
      classesCount: classes.length,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha no lote financeiro.";
    await queryDb(
      `update app_financial_sync_runs set status='failed',finished_at=now(),error_summary=$2 where id=$1`,
      [run.id, message],
    );
    await queryDb(
      `update app_financial_integrations set last_sync_at=now(),last_error=$2,updated_at=now() where unit_id=$1 and provider=$3`,
      [run.unit_id, message, PROVIDER],
    );
    return { processed: true, completed: true, status: "failed" };
  } finally {
    clearInterval(heartbeat);
  }
}

async function finishSyncRun(runId: string, unitId: string) {
  await queryDb(
    `update app_financial_installments i set status='not_returned',not_returned_at=coalesce(not_returned_at,now()),updated_at=now()
     where i.unit_id=$1 and i.status<>'not_returned' and i.last_seen_sync_run_id is distinct from $2
       and exists(select 1 from app_financial_enrollments e where e.student_id=i.student_id
         and e.last_financial_lookup_at >= (select started_at from app_financial_sync_runs where id=$2)
         and e.financial_lookup_status in ('FOUND','NOT_FOUND'))`,
    [unitId, runId],
  );
  const result = await queryDb<{ errors_count: number }>(
    `select errors_count from app_financial_sync_runs where id=$1`,
    [runId],
  );
  const partial = Number(result.rows[0]?.errors_count ?? 0) > 0;
  await queryDb(
    `update app_financial_sync_runs set status=$2,finished_at=now(),checkpoint=checkpoint-'leaseUntil' where id=$1`,
    [runId, partial ? "partial" : "completed"],
  );
  await queryDb(
    `update app_financial_integrations set last_sync_at=now(),
       last_successful_sync_at=case when $2::boolean then last_successful_sync_at else now() end,
       last_error=case when $2::boolean then 'Sincronização parcial: alguns alunos não puderam ser consultados.' else null end,
       updated_at=now() where unit_id=$1 and provider=$3`,
    [unitId, partial, PROVIDER],
  );
  return { processed: true, completed: true, status: partial ? "partial" : "completed", runId };
}

export async function getFinancialDashboard(unitId: string, params = new URLSearchParams()) {
  await ensureFinancialSchema();
  const filters = parseFinancialFilters(params);
  const filter = buildFinancialFilterSql(filters, 2);
  // A single statement gives all charts and totals the same database snapshot.
  const result = await queryDb(`
    with base as (
      select i.*, e.class_name,e.external_class_id,e.course_name,e.financial_lookup_status,s.full_name,s.cpf,s.phone,s.phone2,e.external_enrollment_id
      from ${LIVE_FINANCIAL_INSTALLMENTS} i
      join app_financial_students s on s.id=i.student_id and s.unit_id=$1
      left join app_financial_enrollments e on e.id=i.enrollment_id and e.unit_id=$1
      where i.unit_id=$1
    ), scoped as (
      select i.* from base i
      join app_financial_students s on s.id=i.student_id and s.unit_id=$1
      left join app_financial_enrollments e on e.id=i.enrollment_id and e.unit_id=$1
      where true ${filter.sql}
    ), open_rows as (select * from scoped where status<>'not_returned'),
    aging as (
      select case when days_overdue<=7 then '1-7' when days_overdue<=15 then '8-15'
        when days_overdue<=30 then '16-30' when days_overdue<=60 then '31-60'
        when days_overdue<=90 then '61-90' when days_overdue<=180 then '91-180'
        when days_overdue<=365 then '181-365' else '366+' end bucket,
        count(*)::int count,sum(total_amount)::float amount
      from open_rows where status='overdue' group by 1
    ), prevention as (
      select case when signed_days=0 then 'today' when signed_days>=-7 then '1-7'
        when signed_days>=-15 then '8-15' when signed_days>=-30 then '16-30'
        when signed_days>=-60 then '31-60' when signed_days>=-90 then '61-90' else '91+' end bucket,
        count(*)::int count,count(distinct student_id)::int students,sum(total_amount)::float amount
      from open_rows where signed_days<=0 group by 1
    ), calendar as (
      select due_date::text as "day",count(*)::int count,count(distinct student_id)::int students,sum(total_amount)::float amount
      from open_rows where signed_days between -30 and 0 group by due_date order by due_date
    ), months as (
      select to_char(due_date,'YYYY-MM') month_key,
        coalesce(sum(total_amount) filter(where status='overdue'),0)::float overdue,
        coalesce(sum(total_amount) filter(where status='due_today'),0)::float today,
        coalesce(sum(total_amount) filter(where status='upcoming'),0)::float upcoming
      from open_rows group by 1 order by 1
    ), classes as (
      select coalesce(min(nullif(btrim(class_name),'')),'Sem turma') name,coalesce(external_class_id,'') class_id,
        min(class_name) filter_value,coalesce(string_agg(distinct btrim(course_name),' · '),'Sem curso') course,
        count(distinct student_id)::int students,
        count(distinct student_id) filter(where status='overdue')::int overdue_students,
        count(distinct student_id) filter(where signed_days between -7 and 0)::int prevention_students,
        coalesce(sum(total_amount) filter(where status='overdue'),0)::float overdue,
        coalesce(sum(total_amount) filter(where status='due_today'),0)::float today,
        coalesce(sum(total_amount) filter(where signed_days between -7 and -1),0)::float next7,
        coalesce(sum(total_amount) filter(where signed_days<-7),0)::float later,
        coalesce(sum(total_amount),0)::float total,
        coalesce(max(days_overdue),0)::int max_delay,
        min(due_date) filter(where signed_days<=0)::text next_due
      from open_rows group by external_class_id,case when external_class_id is null or external_class_id='' then coalesce(nullif(btrim(class_name),''),'Sem turma') else null end
    ), upcoming_students as (
      select student_id,full_name,min(due_date)::text due_date,
        (${FINANCIAL_TODAY_SQL}-min(due_date))::int signed_days,
        count(*)::int count,sum(total_amount)::float amount,
        string_agg(distinct class_name,', ') class_name
      from open_rows where signed_days between -7 and 0 group by student_id,full_name
      order by min(due_date),sum(total_amount) desc limit 8
    )
    select
      ${FINANCIAL_TODAY_SQL}::text as_of,
      (select last_successful_sync_at::text from app_financial_integrations where unit_id=$1 and provider='caez') last_sync,
      (select coalesce(sum(total_amount),0)::float from base where status<>'not_returned') portfolio_total,
      (select count(distinct student_id)::int from base where status<>'not_returned') portfolio_students,
      (select count(*)::int from app_financial_students where unit_id=$1) registered_students,
      (select count(*)::int from base where status='not_returned') not_returned_count,
      count(distinct student_id)::int total_students,
      count(distinct enrollment_id)::int total_enrollments,count(*)::int installments_count,
      coalesce(sum(total_amount),0)::float total_open_amount,
      coalesce(sum(total_amount) filter(where status='overdue'),0)::float overdue_amount,
      count(*) filter(where status='overdue')::int overdue_count,
      coalesce(sum(total_amount) filter(where status='due_today'),0)::float due_today_amount,
      count(*) filter(where status='due_today')::int due_today_count,
      coalesce(sum(total_amount) filter(where status='upcoming'),0)::float upcoming_amount,
      count(*) filter(where status='upcoming')::int upcoming_count,
      count(distinct student_id) filter(where status='overdue')::int students_overdue,
      count(distinct student_id) filter(where status='due_today')::int students_today,
      count(distinct student_id) filter(where status='upcoming')::int students_upcoming,
      coalesce(sum(total_amount) filter(where signed_days between -7 and -1),0)::float next7_amount,
      coalesce(sum(total_amount) filter(where signed_days between -30 and -1),0)::float next30_amount,
      count(distinct student_id) filter(where signed_days between -7 and 0)::int next7_students,
      coalesce(max(days_overdue),0)::int max_overdue_days,
      coalesce(avg(days_overdue) filter(where status='overdue'),0)::float avg_overdue_days,
      min(-signed_days) filter(where status='upcoming')::int next_due_days,
      (select count(*)::int from app_financial_promises where unit_id=$1 and status='open' and promised_date=${FINANCIAL_TODAY_SQL}) promises_today,
      (select count(*)::int from app_financial_promises where unit_id=$1 and status='open' and promised_date<${FINANCIAL_TODAY_SQL}) broken_promises,
      (select count(*)::int from app_financial_enrollments where unit_id=$1 and financial_lookup_status='NOT_FOUND') not_found_financial_count,
      coalesce((select jsonb_agg(aging) from aging),'[]'::jsonb) aging,
      coalesce((select jsonb_agg(prevention) from prevention),'[]'::jsonb) prevention,
      coalesce((select jsonb_agg(calendar order by "day") from calendar),'[]'::jsonb) calendar,
      coalesce((select jsonb_agg(months order by month_key) from months),'[]'::jsonb) months,
      coalesce((select jsonb_agg(classes order by total desc) from classes),'[]'::jsonb) classes,
      coalesce((select jsonb_agg(upcoming_students order by due_date,amount desc) from upcoming_students),'[]'::jsonb) upcoming_students
    from open_rows`, [unitId, ...filter.values]);
  return result.rows[0];
}

export async function listTodayCollections(unitId: string, params = new URLSearchParams()) {
  await ensureFinancialSchema();
  const filters = parseFinancialFilters(params);
  const filter = buildFinancialFilterSql(filters, 2);
  const defaultScope =
    !filters.hasPeriod && !filters.status ? " and i.status in ('overdue','due_today')" : filters.status==="not_returned" ? "" : " and i.status<>'not_returned'";
  const result = await queryDb(
    `select i.id installment_id,s.id student_id,s.full_name,s.phone,e.course_name,e.class_name,e.external_enrollment_id,
      i.responsible_name,i.responsible_phone,i.due_date::text,i.days_overdue,i.signed_days,i.original_amount::float,
      i.penalty_amount::float,i.interest_amount::float,i.total_amount::float,
      i.status,i.course_suspended,a.performed_at::text last_contact_at,
      p.promised_date::text,p.promised_amount::float,
      ((case when p.status='open' and p.promised_date<${FINANCIAL_TODAY_SQL} then 100 when i.days_overdue>90 then 90
        when i.days_overdue between 61 and 90 then 80 when i.days_overdue between 31 and 60 then 70
        when i.days_overdue between 16 and 30 then 50 when i.days_overdue between 8 and 15 then 35
        when i.days_overdue between 1 and 7 then 20 when i.status='due_today' then 10 else 0 end)
       + case when i.total_amount>=1000 then 15 when i.total_amount>=500 then 10 else 0 end
       + case when i.course_suspended then 20 else 0 end)::int score
     from ${LIVE_FINANCIAL_INSTALLMENTS} i join app_financial_students s on s.id=i.student_id and s.unit_id=$1
     left join app_financial_enrollments e on e.id=i.enrollment_id and e.unit_id=$1
     left join lateral(select performed_at from app_financial_collection_actions where unit_id=$1 and student_id=s.id order by performed_at desc limit 1)a on true
     left join lateral(select promised_date,promised_amount,status from app_financial_promises where unit_id=$1 and student_id=s.id and status='open' order by promised_date asc limit 1)p on true
     where ${financialUnitSql()}${defaultScope}${filter.sql}
     order by ${params.has("sort") ? financialOrderSql(filters)+",score desc" : "score desc,i.due_date asc"},i.id limit 500`,
    [unitId, ...filter.values],
  );
  return result.rows;
}

export async function listFinancialStudents(unitId: string, params: URLSearchParams) {
  await ensureFinancialSchema();
  const financialFilters = parseFinancialFilters(params);
  const filter = buildFinancialFilterSql(financialFilters, 2);
  const page = Math.max(1, Number(params.get("page") ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(params.get("pageSize") ?? 25) || 25));
  const limitParameter = 2 + filter.values.length;
  const offsetParameter = limitParameter + 1;
  const sortColumn = { due_date: "sort_due_date", days_overdue: "max_overdue_days", amount: "open_amount" }[financialFilters.sort];
  const order = params.has("sort") ? `${sortColumn} ${financialFilters.direction} nulls last, priority_score desc` : "priority_score desc,max_overdue_days desc";
  const result = await queryDb(
    `with rows as (
      select s.id,s.full_name,s.phone,
        string_agg(distinct e.external_enrollment_id, ', ' order by e.external_enrollment_id) external_enrollment_id,
        string_agg(distinct e.course_name, ', ' order by e.course_name) course_name,
        string_agg(distinct e.class_name, ', ' order by e.class_name) class_name,
        string_agg(distinct e.financial_lookup_status, ', ' order by e.financial_lookup_status) financial_lookup_status,
        max(i.responsible_name) responsible_name,max(i.responsible_phone) responsible_phone,
        coalesce(sum(i.total_amount) filter(where i.status in ('overdue','due_today','upcoming')),0)::float open_amount,
        coalesce(sum(i.total_amount) filter(where i.status='overdue'),0)::float overdue_amount,
        count(i.id) filter(where i.status='overdue')::int overdue_count,
        count(i.id) filter(where i.status in ('overdue','due_today','upcoming'))::int open_count,
        coalesce(max(i.days_overdue) filter(where i.status='overdue'),0)::int max_overdue_days,
        min(i.due_date) filter(where i.status in ('overdue','due_today','upcoming'))::text sort_due_date,
        min(i.due_date) filter(where i.status in ('due_today','upcoming'))::text next_due_date,
        min(-i.signed_days) filter(where i.status in ('due_today','upcoming'))::int next_due_days,
        coalesce(sum(i.total_amount) filter(where i.status='upcoming'),0)::float upcoming_amount,
        coalesce(sum(i.total_amount) filter(where i.status='due_today'),0)::float due_today_amount,
        a.performed_at::text last_contact_at,p.promised_date::text,p.promised_amount::float,
        coalesce(max(case when i.id is not null and i.status in ('overdue','due_today','upcoming') then
          (case when p.promised_date<${FINANCIAL_TODAY_SQL} then 100 when i.days_overdue>90 then 90
          when i.days_overdue between 61 and 90 then 80 when i.days_overdue between 31 and 60 then 70
          when i.days_overdue between 16 and 30 then 50 when i.days_overdue between 8 and 15 then 35
          when i.days_overdue between 1 and 7 then 20 when i.status='due_today' then 10 else 0 end)
          + case when i.total_amount>=1000 then 15 when i.total_amount>=500 then 10 else 0 end
          + case when i.course_suspended then 20 else 0 end else 0 end),0)::int priority_score
      from app_financial_students s
      left join app_financial_enrollments e on e.student_id=s.id and e.unit_id=$1
      left join ${LIVE_FINANCIAL_INSTALLMENTS} i on i.enrollment_id=e.id and i.unit_id=$1 and i.student_id=s.id
      left join lateral(select performed_at from app_financial_collection_actions where unit_id=$1 and student_id=s.id order by performed_at desc limit 1)a on true
      left join lateral(select promised_date,promised_amount from app_financial_promises where unit_id=$1 and student_id=s.id and status='open' order by promised_date asc limit 1)p on true
      where ${financialUnitSql("s")}${filter.sql}${financialFilters.status==="not_returned"?"":" and (i.id is null or i.status<>'not_returned')"}
      group by s.id,s.full_name,s.phone,a.performed_at,p.promised_date,p.promised_amount
    )
    select *,count(*) over()::int total_count from rows order by ${order},full_name asc,id asc limit $${limitParameter} offset $${offsetParameter}`,
    [unitId, ...filter.values, pageSize, (page - 1) * pageSize],
  );
  const filters = await queryDb<{ courses: Array<string>; classes: Array<string> }>(
    `select array_remove(array_agg(distinct course_name order by course_name),null) courses,
      array_remove(array_agg(distinct class_name order by class_name),null) classes from app_financial_enrollments where unit_id=$1`,
    [unitId],
  );
  return {
    students: result.rows,
    total: Number(result.rows[0]?.total_count ?? 0),
    page,
    pageSize,
    filters: normalizeFinancialFilterOptions(filters.rows[0] ?? null),
  };
}

export async function getFinancialStudentProfile(unitId: string, studentId: string) {
  await ensureFinancialSchema();
  const student = await queryDb(
    `select s.id,s.full_name,s.phone,s.phone2,s.email,e.enrollment_id,e.external_enrollment_id,
      e.course_name,e.class_name,e.enrollment_date,e.start_date,e.end_date,e.financial_lookup_status,
      coalesce(fin.overdue_amount,0)::float overdue_amount,
      coalesce(fin.upcoming_amount,0)::float upcoming_amount,
      coalesce(fin.due_today_amount,0)::float due_today_amount,
      coalesce(fin.open_amount,0)::float open_amount,
      coalesce(fin.overdue_count,0)::int overdue_count,
      coalesce(fin.max_overdue_days,0)::int max_overdue_days,
      fin.responsible_name,fin.responsible_phone,fin.responsible_email
     from app_financial_students s
     left join lateral (
       select max(id::text)::uuid enrollment_id,
         string_agg(distinct external_enrollment_id, ', ' order by external_enrollment_id) external_enrollment_id,
         string_agg(distinct course_name, ', ' order by course_name) course_name,
         string_agg(distinct class_name, ', ' order by class_name) class_name,
         min(enrollment_date)::text enrollment_date,min(start_date)::text start_date,max(end_date)::text end_date,
         string_agg(distinct financial_lookup_status, ', ' order by financial_lookup_status) financial_lookup_status
       from app_financial_enrollments where unit_id=$1 and student_id=s.id
     ) e on true
     left join lateral (
       select sum(total_amount) filter(where status='overdue') overdue_amount,
         sum(total_amount) filter(where status='upcoming') upcoming_amount,
         sum(total_amount) filter(where status='due_today') due_today_amount,sum(total_amount) open_amount,
         count(*) filter(where status='overdue') overdue_count,
         max(days_overdue) filter(where status='overdue') max_overdue_days,
         max(responsible_name) responsible_name,max(responsible_phone) responsible_phone,max(responsible_email) responsible_email
       from ${LIVE_FINANCIAL_INSTALLMENTS} live where unit_id=$1 and student_id=s.id and status<>'not_returned'
     ) fin on true
     where s.unit_id=$1 and s.id=$2 limit 1`,
    [unitId, studentId],
  );
  if (!student.rows[0]) return null;
  const installments = await queryDb(
    `select id,due_date::text,original_amount::float,penalty_amount::float,interest_amount::float,total_amount::float,
      days_overdue,signed_days,status,boleto_url,course_suspended,restriction_type from ${LIVE_FINANCIAL_INSTALLMENTS} live
     where unit_id=$1 and student_id=$2 order by due_date asc`,
    [unitId, studentId],
  );
  const actions = await queryDb(
    `select a.id,a.type,a.status,a.notes,a.performed_at::text,u.name performed_by_name from app_financial_collection_actions a
     left join app_users u on u.id=a.performed_by where a.unit_id=$1 and a.student_id=$2 order by a.performed_at desc limit 100`,
    [unitId, studentId],
  );
  const promises = await queryDb(
    `select id,installment_id,promised_date::text,promised_amount::float,
      case when status='open' and promised_date<${FINANCIAL_TODAY_SQL} then 'broken' else status end status,notes,created_at::text
     from app_financial_promises where unit_id=$1 and student_id=$2 order by created_at desc`,
    [unitId, studentId],
  );
  return {
    student: student.rows[0],
    installments: installments.rows,
    actions: actions.rows,
    promises: promises.rows,
  };
}

export async function createCollectionAction(
  unitId: string,
  userId: string,
  body: Record<string, unknown>,
) {
  await ensureFinancialSchema();
  const type = String(body.type ?? "");
  const status = String(body.status ?? "");
  const studentId = String(body.studentId ?? "");
  if (
    !["whatsapp", "call", "manual_contact", "note"].includes(type) ||
    !["attempted", "answered", "no_answer", "negotiating", "resolved"].includes(status) ||
    !studentId
  )
    throw new Error("Dados do contato inválidos.");
  const result = await queryDb(
    `insert into app_financial_collection_actions(unit_id,student_id,enrollment_id,installment_id,type,status,notes,performed_by)
     select $1,s.id,$3::uuid,$4::uuid,$5,$6,nullif($7,''),$8 from app_financial_students s where s.id=$2 and s.unit_id=$1 returning id,performed_at::text`,
    [
      unitId,
      studentId,
      body.enrollmentId || null,
      body.installmentId || null,
      type,
      status,
      String(body.notes ?? "").trim(),
      userId,
    ],
  );
  if (!result.rows[0]) throw new Error("Aluno financeiro não encontrado.");
  return result.rows[0];
}

export async function createFinancialPromise(
  unitId: string,
  userId: string,
  body: Record<string, unknown>,
) {
  await ensureFinancialSchema();
  const studentId = String(body.studentId ?? "");
  const date = String(body.promisedDate ?? "");
  const promisedAmount = amount(body.promisedAmount);
  if (!studentId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || promisedAmount <= 0)
    throw new Error("Dados da promessa inválidos.");
  const result = await queryDb(
    `insert into app_financial_promises(unit_id,student_id,installment_id,promised_date,promised_amount,notes,created_by)
     select $1,s.id,$3::uuid,$4,$5,nullif($6,''),$7 from app_financial_students s where s.id=$2 and s.unit_id=$1 returning id,created_at::text`,
    [
      unitId,
      studentId,
      body.installmentId || null,
      date,
      promisedAmount,
      String(body.notes ?? "").trim(),
      userId,
    ],
  );
  if (!result.rows[0]) throw new Error("Aluno financeiro não encontrado.");
  return result.rows[0];
}
