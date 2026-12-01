export function fullName(person: { name: string; last_name?: string }) {
  return [person.name, person.last_name].filter(Boolean).join(" ");
}

export function storeLocation(name: string) {
  return name.replace(/^El Patio(?: del Café)?\s*·\s*/, "");
}

export function fullStoreName(name: string) {
  return `El Patio del Café · ${storeLocation(name)}`;
}
