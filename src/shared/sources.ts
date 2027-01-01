// Curated read-only routes. The runtime also checks the managed account,
// final address, author link and page evidence on every read.
export const readRoutes: Record<string, { trend: string; profile: string; post: RegExp }> = {
  instagram: { trend: '/explore/', profile: '/', post: /^\/(p|reel)\/[\w-]+\/?$/ },
  youtube: { trend: '/feed/trending', profile: '/@', post: /^\/(?:watch\?v=|shorts\/)[\w-]+$/ },
  threads: { trend: '/search', profile: '/@', post: /^\/@[\w.-]+\/post\/[\w-]+$/ }
}
