export function serverInitial(name: string): string {
  return name.trim().charAt(0).toLocaleUpperCase() || "S";
}
