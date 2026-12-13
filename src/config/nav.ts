/** Navigation: three dropdowns like the reference's mega menus, each with one feature card and plain links. */
export type NavLink = { href: string; label: string; note: string };
export type NavMenu = { label: string; card: NavLink; links: NavLink[] };

export const MENUS: NavMenu[] = [
  {
    label: "Index",
    card: { href: "/spenders", label: "Spender board", note: "Every spender with open approvals, ranked by the dollars it could pull." },
    links: [
      { href: "/address", label: "Check an address", note: "Your open approvals at the largest spenders, read live." },
      { href: "/#recount", label: "Recount a spender", note: "20 random pairs read live and compared with the day's root." },
    ],
  },
  {
    label: "Ledger",
    card: { href: "/evidence", label: "Evidence", note: "Published days, random checks, faults and the contract's state." },
    links: [
      { href: "/method", label: "Method", note: "How a pair, a leaf and a dollar figure are counted." },
      { href: "/evidence#check", label: "Check a leaf", note: "Merkle and storage proofs checked in your browser." },
    ],
  },
  {
    label: "Project",
    card: { href: "/roadmap", label: "Roadmap", note: "What runs today and what is planned, labelled as planned." },
    links: [
      { href: "/token", label: "Token", note: "$ALRA and the token features (Concept)." },
      { href: "/llms.txt", label: "llms.txt", note: "Plain-text summary for machines." },
    ],
  },
];

export const FOOTER: { title: string; links: { href: string; label: string }[] }[] = [
  { title: "Index", links: [{ href: "/spenders", label: "Spender board" }, { href: "/address", label: "Check an address" }, { href: "/#recount", label: "Recount a spender" }] },
  { title: "Ledger", links: [{ href: "/evidence", label: "Evidence" }, { href: "/method", label: "Method" }, { href: "/api/proof", label: "Proof (JSON)" }, { href: "/api/health", label: "Health" }] },
  { title: "Project", links: [{ href: "/roadmap", label: "Roadmap" }, { href: "/token", label: "Token" }, { href: "/llms.txt", label: "llms.txt" }] },
];
