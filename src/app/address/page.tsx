import { PageHead } from "@/components/page/PageHead";
import { AddressForm } from "@/components/address/AddressForm";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ path: "/address", title: "Check an address | ALLOWRA", description: "Paste a Robinhood Chain address to see its open approvals of the official stock tokens, USDG and WETH, and which spenders could pull from it." });

export default function AddressIndex() {
  return (
    <>
      <PageHead label="Address check" title="Which spenders can reach a wallet?">
        Paste any address. The list comes from the latest day file and every row is read again live from the token contract. Read only: no signature, no transaction.
      </PageHead>
      <section className="sec sec-white on-light">
        <div className="wrap max-w-[760px]">
          <AddressForm />
        </div>
      </section>
    </>
  );
}
