import assert from "node:assert/strict";
import test from "node:test";
import {
  canViewCrmFinancialSwitcher,
  type UserRole,
} from "../src/lib/auth-types.ts";

test("DEV visualiza somente CRM e Financeiro no topo", () => {
  assert.equal(canViewCrmFinancialSwitcher("DEV"), true);
});

test("CEO visualiza somente CRM e Financeiro no topo", () => {
  assert.equal(canViewCrmFinancialSwitcher("CEO"), true);
});

test("demais perfis não visualizam o seletor de sistemas", () => {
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
