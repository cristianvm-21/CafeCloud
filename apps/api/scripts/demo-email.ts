import { employeeNames } from "./demo-names.ts";

const emailPart = (name: string) => name.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "")
  .replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "");

export function demoEmail(code: string) {
  if (code === "demo-admin") return "admin@cafecloud.com";
  const match = /^demo-(0[1-9]|10)-([1-3])$/.exec(code);
  if (!match) throw new Error(`Código de cuenta desconocido: ${code}`);
  const [name, lastName] = employeeNames[(Number(match[1]) - 1) * 3 + Number(match[2]) - 1];
  return `${emailPart(name)}.${emailPart(lastName)}@cafecloud.com`;
}
