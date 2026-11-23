// Supplemental optional environment bindings / secrets not present in wrangler.jsonc vars
interface Env {
  TRUST_CF_ACCESS?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  CF_ACCESS_ALLOWED_EMAILS?: string;
  PUBLIC_BASE_URL?: string;
  API_TOKEN?: string;
}
