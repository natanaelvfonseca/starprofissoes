import assert from "node:assert/strict";
import test from "node:test";
import {
  canViewCrmFinancialSwitcher,
  type UserRole,
} from "../src/lib/auth-types.ts";

test("DEV visualiza o seletor de módulos no topo", () => {
  assert.equal(canViewCrmFinancialSwitcher("DEV"), true);
});

test("CEO visualiza o seletor de módulos no topo", () => {
  assert.equal(canViewCrmFinancialSwitcher("CEO"), true);
});

test("demais perfis não visualizam o seletor financeiro", () => {
  const roles: Array<UserRole> = ["CVO", "DIRETOR", "GERENTE", "MARKETING", "CONSULTOR"];

  for (const role of roles) {
    assert.equal(canViewCrmFinancialSwitcher(role), false);
  }
});

import { readFileSync } from "node:fs";
test("o seletor não contém o portal Aluno e o endereço legado redireciona ao CRM", () => {
  const topbar = readFileSync(new URL("../src/components/layout/Topbar.tsx", import.meta.url), "utf8");
  const portal = readFileSync(new URL("../src/routes/aluno.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(topbar, /to="\/aluno"|canShowStudent|GraduationCap/);
  assert.match(portal, /redirect\(\{ to: "\/", replace: true \}\)/);
});

import { canAccessSdr } from "../src/lib/sdr.ts";
test("SDR aparece independentemente da permissão financeira", () => {
  for (const role of ["DIRETOR", "MARKETING", "GERENTE"] as const) {
    assert.equal(canAccessSdr(role), true);
    assert.equal(canViewCrmFinancialSwitcher(role), false);
  }
  const topbar = readFileSync(new URL("../src/components/layout/Topbar.tsx", import.meta.url), "utf8");
  assert.match(topbar, /canShowCrmFinancial \|\| canShowSdr/);
  assert.match(topbar, /\{canShowCrmFinancial && \(\s*<Button[\s\S]*?to="\/financeiro"/);
  assert.match(topbar, /\{canShowSdr && \(\s*<Button[\s\S]*?to="\/sdr"/);
});
