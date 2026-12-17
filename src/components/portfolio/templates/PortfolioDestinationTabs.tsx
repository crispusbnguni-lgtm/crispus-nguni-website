"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { getPortfolioDestinations } from "@/lib/product/portfolio-destinations";
import type { PortfolioSectionId } from "@/lib/product/portfolio-templates";
import styles from "./ProductPortfolioRenderer.module.css";
import { LensGlass } from "@/components/ui/LensGlass";

export function PortfolioDestinationTabs({ templateId, available, panels, professional = false }: { templateId: string; available: readonly PortfolioSectionId[]; panels: Partial<Record<string, ReactNode>>; professional?: boolean }) {
  const destinations = getPortfolioDestinations(templateId, available);
  const [active, setActive] = useState("home");
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  useEffect(() => {
    const sync = () => { const key = window.location.hash.slice(1); const destination = destinations.find((item) => item.id === key || item.sections.includes(key as PortfolioSectionId)); if (destination) { setActive(destination.id); window.requestAnimationFrame(() => document.getElementById(key)?.scrollIntoView({ block: "start" })); } };
    sync(); window.addEventListener("hashchange", sync); window.addEventListener("popstate", sync); return () => { window.removeEventListener("hashchange", sync); window.removeEventListener("popstate", sync); };
  }, [destinations]);
  function choose(id: string, focus = false) {
    setActive(id);
    if (typeof window !== "undefined") window.history.pushState(null, "", `${window.location.pathname}${window.location.search}#${id}`);
    if (focus) refs.current[id]?.focus();
  }
  return <>
    <LensGlass className={styles.destinationGlass} radius={professional ? 22 : 18} style={{ position: "sticky", top: 0, zIndex: 20 }}>
      <nav className={styles.destinationNav} role="tablist" aria-label="Portfolio content">
      {destinations.map((item, index) => <button key={item.id} ref={(node) => { refs.current[item.id] = node; }} id={`portfolio-tab-${item.id}`} type="button" role="tab" aria-selected={active === item.id} aria-controls={`portfolio-panel-${item.id}`} tabIndex={active === item.id ? 0 : -1} onClick={() => choose(item.id)} onKeyDown={(event) => { let next = index; if (event.key === "ArrowRight") next = (index + 1) % destinations.length; else if (event.key === "ArrowLeft") next = (index - 1 + destinations.length) % destinations.length; else if (event.key === "Home") next = 0; else if (event.key === "End") next = destinations.length - 1; else return; event.preventDefault(); choose(destinations[next].id, true); }}>{item.label}</button>)}
      </nav>
    </LensGlass>
    {destinations.map((item) => <section key={item.id} id={`portfolio-panel-${item.id}`} role="tabpanel" aria-labelledby={`portfolio-tab-${item.id}`} hidden={active !== item.id} className={styles.destinationPanel}>{item.sections.map((section) => panels[section] ? <div key={section} className={`${styles.section} ${styles[`section_${section}`]}`}>{panels[section]}</div> : null)}</section>)}
  </>;
}
