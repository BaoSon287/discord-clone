export interface AppConfig {
  port: number;
  clientOrigin: string;
  databaseUrl: string;
  jwtSecret: string;
}

function required(name: "DATABASE_URL" | "JWT_SECRET"): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is missing`);
  return value;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.PORT) || 3000,
    clientOrigin: process.env.CLIENT_ORIGIN ?? "http://localhost:5173",
    databaseUrl: required("DATABASE_URL"),
    jwtSecret: required("JWT_SECRET")
  };
}

export function getJwtSecret(): string {
  return required("JWT_SECRET");
}
