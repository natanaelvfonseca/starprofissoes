// Read-only projection: amounts remain the latest CAEZ snapshot; dates roll daily.
// Do not reintroduce a title that the provider stopped returning.
export const FINANCIAL_TODAY_SQL = "(now() at time zone 'America/Sao_Paulo')::date";
export const LIVE_FINANCIAL_INSTALLMENTS = `(select r.id,r.unit_id,r.student_id,r.enrollment_id,r.external_title_id,r.due_date,
 r.original_amount,r.penalty_amount,r.interest_amount,r.total_amount,
 greatest(0,${FINANCIAL_TODAY_SQL}-r.due_date)::int days_overdue,
 (${FINANCIAL_TODAY_SQL}-r.due_date)::int signed_days,
 case when r.not_returned_at is not null or r.status='not_returned' then 'not_returned'
 when r.due_date<${FINANCIAL_TODAY_SQL} then 'overdue' when r.due_date=${FINANCIAL_TODAY_SQL} then 'due_today' else 'upcoming' end status,
 r.boleto_url,r.course_suspended,r.restriction_type,r.responsible_external_id,r.responsible_name,r.responsible_document,
 r.responsible_phone,r.responsible_email,r.last_seen_at,r.not_returned_at
 from app_financial_installments r)`;
