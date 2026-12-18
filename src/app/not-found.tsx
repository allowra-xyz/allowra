import Link from "next/link";

export default function NotFound() {
  return (
    <div className="phead min-h-[70vh]">
      <div className="wrap grid gap-6">
        <p className="t-label text-[var(--color-neon)]">404</p>
        <h1 className="t-display max-w-[14ch]">Nothing at this address.</h1>
        <p className="max-w-[56ch] text-white/75">This page does not exist. The spender board lists the spenders of the latest counted day.</p>
        <div>
          <Link href="/spenders" className="btn btn-white">
            Open the board
          </Link>
        </div>
      </div>
    </div>
  );
}
