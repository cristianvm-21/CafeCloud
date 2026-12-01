export function LoadingScreen({ message = "Cargando…" }: { message?: string }) {
  return (
    <main className="grid min-h-dvh place-items-center px-6 py-10 text-center">
      <div>
        <div aria-hidden="true" className="relative mx-auto grid size-24 place-items-center text-[#54352a]">
          <span className="absolute inset-0 rounded-full border-[3px] border-[#dfcfc2] border-t-[#774936] motion-safe:animate-spin" />
          <svg viewBox="0 0 48 48" fill="none" className="size-12" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
            <path d="M12 16h24l-3.8 21.5a3 3 0 0 1-3 2.5H18.8a3 3 0 0 1-3-2.5L12 16Z" fill="#fffaf4" />
            <path d="M13.4 23h21.2l-1.7 10H15.1l-1.7-10Z" fill="#d9bba5" />
            <path d="m13.5 12 2.3-4h16.4l2.3 4" fill="#fffaf4" />
            <rect x="10" y="12" width="28" height="5" rx="1.6" fill="#54352a" />
          </svg>
        </div>
        <h1 className="mt-5 font-serif text-4xl tracking-tight">CaféCloud</h1>
        <p role="status" className="mt-2 text-sm text-[#634c40]">{message}</p>
      </div>
    </main>
  );
}
