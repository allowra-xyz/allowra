import { notFound } from "next/navigation";
import { explorerAddress, isAddress, shortAddress } from "@/config/brand";
import { PageHead } from "@/components/page/PageHead";
import { AddressView } from "@/components/address/AddressView";
import { AddressForm } from "@/components/address/AddressForm";
import { LIMITS, pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ a: string }> }) {
  const a = (await params).a.toLowerCase();
  return pageMeta({ path: `/address/${a}`, title: `Approvals of ${shortAddress(a)} | ALLOWRA`, description: `Open approvals of ${a} to spenders on Robinhood Chain, from the latest day and read again live.`, noindex: true });
}

export default async function AddressPage({ params }: { params: Promise<{ a: string }> }) {
  const a = (await params).a.toLowerCase();
  if (!isAddress(a)) notFound();
  return (
    <>
      <PageHead label="Address check" title="Open approvals of this wallet." aside={<AddressForm tone="dark" initial={a} />}>
        <a className="tlink mono break-all" href={explorerAddress(a)} target="_blank" rel="noreferrer">
          {a}
        </a>
      </PageHead>
      <section className="sec sec-white on-light">
        <div className="wrap">
          <AddressView address={a} />
          <p className="note mt-10 max-w-[760px]">{LIMITS}</p>
        </div>
      </section>
    </>
  );
}
