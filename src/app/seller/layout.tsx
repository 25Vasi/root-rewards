/**
 * Seller Hub is read from Firestore on each visit. Treating the route as
 * dynamic avoids replaying a pre-approval client tree after a mobile soft nav.
 */
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export default function SellerSectionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
