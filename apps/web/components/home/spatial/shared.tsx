import Image from "next/image";
import { Bot, Compass, LibraryBig, Telescope, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { people } from "./home-model";
export const roomIcons = [Compass, LibraryBig, Telescope] as const;
export function Face({ id }: { id: number }) {
  const person = people[id];
  return person ? (
    <Image width={32} height={32} className="wx-face" alt={person[0]} src={person[2]} />
  ) : (
    <span className="wx-face wx-bot">
      <Bot size={19} />
    </span>
  );
}
export function Sheet({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      data-testid="space-sheet"
      className="wx-sheet"
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <button data-testid="sheet-close" aria-label="关闭" className="wx-icon" onClick={close}>
            <X size={19} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
