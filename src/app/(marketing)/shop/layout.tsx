/**
 * Shop routes must not sit in the client router cache as static pages.
 * A soft navigation (the mobile menu) would otherwise replay the list from
 * before a shop was approved. Dynamic stale time is 0.
 */
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export default function ShopSectionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
