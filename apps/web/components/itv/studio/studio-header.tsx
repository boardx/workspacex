import Image from "next/image";
import { ChevronRight, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ReactNode } from "react";

export function StudioHeader({
  title,
  back,
  menu,
  status,
}: {
  title: string;
  back: () => void;
  menu?: () => void;
  status?: ReactNode;
}) {
  return (
    <header>
      {menu && (
        <Button
          type="button"
          variant="ghost"
          className="btn icon menu-mobile"
          onClick={menu}
          aria-label="展开导航"
        >
          <Menu />
        </Button>
      )}
      <div className="brand">
        <Image src="/favicon-32x32.png" width={27} height={27} alt="" />
        WorkspaceX
      </div>
      <div className="crumbs">
        <Button type="button" className="btn plain" variant="ghost" onClick={back}>
          用户访谈
        </Button>
        <ChevronRight />
        <strong title={title}>{title}</strong>
      </div>
      <div className="right row">{status}</div>
    </header>
  );
}
