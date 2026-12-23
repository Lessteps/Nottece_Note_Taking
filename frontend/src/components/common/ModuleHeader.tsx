// The title bar and the date buttons shared by the Hábitos and Ejercicio views.

export function Header({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex h-12 flex-none items-center gap-3 border-b border-line px-6">
      <h1 className="text-[15px] font-semibold text-text">{title}</h1>
      <div className="ml-auto flex items-center gap-2">{children}</div>
    </div>
  );
}

export function NavButtons({ onPrev, onNext, onToday, label }: {
  onPrev: () => void; onNext: () => void; onToday: () => void; label: string;
}) {
  const btn = "rounded-md border border-line px-2 py-1 text-[12px] text-dim hover:bg-hover hover:text-text";
  return (
    <>
      <span className="mr-1 font-mono text-[12px] text-dim">{label}</span>
      <button type="button" className={btn} onClick={onPrev} aria-label="Anterior">‹</button>
      <button type="button" className={btn} onClick={onToday}>Hoy</button>
      <button type="button" className={btn} onClick={onNext} aria-label="Siguiente">›</button>
    </>
  );
}
