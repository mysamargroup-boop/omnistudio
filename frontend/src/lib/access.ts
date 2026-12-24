/** UI routing only. The backend enforces the same rules on every request. */
const ROUTES: [string, string][] = [
  ["/social", "social.publish"],
  ["/whatsapp", "whatsapp.agent"],
  ["/account", "any"],
  ["/hq", "admin"],
  ["/editor", "tools.editor"],
  ["/insights", "social.analytics"],
  ["/settings", "admin"],
  ["/publish", "admin"],
  ["/pipeline", "studio.pipeline"],
  ["/prompts", "studio.prompts"],
  ["/image", "studio.image"],
  ["/character", "studio.image"],
  ["/video", "studio.video"],
  ["/voice", "studio.voice"],
  ["/metadata", "studio.metadata"],
  ["/vault", "studio.vault"],
  ["/usage", "studio.analytics"],
  ["/brand-kit", "studio.brandkit"],
];

// /hq has its own admin sign-in and checks the role itself.
export const PUBLIC_ROUTES = ["/login", "/hq", "/privacy", "/terms", "/reset", "/about"];

export function routePermission(path: string): string {
  const match = ROUTES.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`));
  return match ? match[1] : "studio.*";
}

export function landingPage(can: (permission: string) => boolean) {
  if (can("studio.*")) return "/";
  return ["/social", "/whatsapp", "/editor", "/insights", "/account"].find((path) => can(routePermission(path))) ?? "/account";
}
