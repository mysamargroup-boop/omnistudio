/** UI routing only. The backend enforces the same rules on every request. */
const ROUTES: [string, string][] = [
  ["/social", "social.publish"],
  ["/account", "any"],
  ["/admin", "admin"],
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

export const PUBLIC_ROUTES = ["/login", "/privacy", "/terms"];

export function routePermission(path: string): string {
  const match = ROUTES.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`));
  return match ? match[1] : "studio.*";
}
