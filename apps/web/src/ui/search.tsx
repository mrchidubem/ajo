import type { CircleDetailDto, CircleSummaryDto, PaymentsDto } from "@ajo/shared";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { faqs } from "../lib/faqs";
import { moment, naira } from "../lib/format";
import { useLang } from "../lib/lang";
import { useMe } from "../lib/session";
import { Dialog, Icon } from ".";

type Hit = { group: string; title: string; note?: string; to: string };
type Found = { circles: CircleSummaryDto[]; details: CircleDetailDto[]; payments: PaymentsDto["rows"] };

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[₦,\s]+/g, " ")
    .trim();

function useFound() {
  const [found, setFound] = useState<Found>({ circles: [], details: [], payments: [] });
  useEffect(() => {
    let gone = false;
    void (async () => {
      const [list, pay] = await Promise.all([
        api.get<{ circles: CircleSummaryDto[] }>("/circles").catch(() => ({ circles: [] })),
        api.get<PaymentsDto>("/me/payments").catch(() => null),
      ]);
      if (gone) return;
      setFound({ circles: list.circles, details: [], payments: pay?.rows ?? [] });
      const details = await Promise.all(
        list.circles.slice(0, 12).map((c) => api.get<CircleDetailDto>(`/circles/${c.id}`).catch(() => null)),
      );
      if (gone) return;
      setFound({
        circles: list.circles,
        details: details.filter((d): d is CircleDetailDto => !!d),
        payments: pay?.rows ?? [],
      });
    })();
    return () => {
      gone = true;
    };
  }, []);
  return found;
}

function SearchPanel({ onClose }: { onClose: () => void }) {
  const { t } = useLang();
  const nav = useNavigate();
  const found = useFound();
  const me = useMe();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => input.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const pages: Hit[] = [
    [t("Home"), "/"],
    [t("Circles"), "/circles"],
    [t("New circle"), "/circles/new"],
    [t("Coming up"), "/calendar"],
    [t("Payments"), "/payments"],
    [t("Activity"), "/activity"],
    [t("What are you saving for?"), "/goals"],
    [t("Settings"), "/settings"],
    [t("Help"), "/help"],
    ...(me.isAdmin ? [[t("Admin"), "/admin"]] : []),
  ].map(([title, to]) => ({ group: t("Pages"), title: title!, to: to! }));

  const q = norm(query);
  const circles: Hit[] = found.circles.map((c) => ({
    group: t("Circles"),
    title: c.name,
    note: naira(c.contributionMinor),
    to: `/circles/${c.id}`,
  }));
  const hits: Hit[] = !q
    ? [...circles.slice(0, 4), ...pages.slice(0, 5)]
    : (() => {
        const people: Hit[] = found.details.flatMap((d) =>
          d.members.map((m) => ({
            group: t("People"),
            title: m.name,
            note: d.circle.name,
            to: `/people/${d.circle.id}/${m.userId}`,
          })),
        );
        const payments: Hit[] = found.payments.map((r) => ({
          group: t("Payments"),
          title: `${r.circle} · ${naira(r.amountMinor)}`,
          note: `${r.kind === "paid" ? t("Cycle {n} contribution", { n: r.number }) : t("You received the pot")} · ${moment(r.at)}`,
          to: "/payments",
        }));
        const answers: Hit[] = faqs(t).map(([title, answer]) => ({
          group: t("Help"),
          title,
          note: answer,
          to: "/help",
        }));
        const seen = new Set<string>();
        return [...circles, ...people, ...payments, ...pages, ...answers]
          .filter((h) => norm(`${h.title} ${h.note ?? ""}`).includes(q))
          .filter((h) => {
            const key = `${h.to}|${h.title}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          })
          .slice(0, 24);
      })();

  const safeActive = Math.min(active, Math.max(0, hits.length - 1));
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(Math.min(safeActive + 1, hits.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(Math.max(safeActive - 1, 0));
    } else if (e.key === "Enter" && hits[safeActive]) {
      e.preventDefault();
      nav(hits[safeActive].to);
      onClose();
    }
  };

  return (
    <div>
      <label className="paper-head flex items-center gap-2.5 px-3.5">
        <Icon name="search" size={17} className="shrink-0 text-muted" />
        <span className="sr-only">{t("Search")}</span>
        <input
          ref={input}
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKey}
          placeholder={t("Search circles, people and payments")}
          className="min-h-12 w-full min-w-0 bg-transparent text-[16px] outline-none md:text-[14px] [&::-webkit-search-cancel-button]:appearance-none"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Close")}
          className="grid size-8 shrink-0 place-items-center rounded-[4px] text-muted hover:bg-sunk hover:text-ink"
        >
          <Icon name="x" size={15} />
        </button>
      </label>
      {hits.length ? (
        <ul className="max-h-[58svh] overflow-y-auto py-1">
          {hits.map((h, i) => (
            <li key={`${h.to}|${h.title}|${i}`}>
              {(i === 0 || hits[i - 1]?.group !== h.group) && (
                <p className="tiny-caps px-3.5 pt-2.5 pb-1 text-muted">{h.group}</p>
              )}
              <Link
                to={h.to}
                onClick={onClose}
                onMouseEnter={() => setActive(i)}
                className={`block px-3.5 py-2 ${i === safeActive ? "bg-sunk" : ""}`}
              >
                <span className="block truncate font-semibold text-[14px]">{h.title}</span>
                {h.note && <span className="block truncate text-[12.5px] text-muted">{h.note}</span>}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-6 text-center text-[14px] text-muted">{t("Nothing matches that.")}</p>
      )}
    </div>
  );
}

export function Search({ wide = false }: { wide?: boolean } = {}) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? "");
      if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      {wide ? (
        <button type="button" onClick={() => setOpen(true)} className="search-wide">
          <Icon name="search" size={17} />
          <span className="min-w-0 flex-1 truncate text-left">{t("Search circles, people and payments")}</span>
          <kbd aria-hidden className="search-kbd">
            {/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"}
          </kbd>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t("Search")}
          className="grid size-9 place-items-center rounded-[6px] text-ink-2 transition-colors hover:bg-sunk hover:text-ink"
        >
          <Icon name="search" size={17} />
        </button>
      )}
      {open &&
        createPortal(
          <Dialog
            label={t("Search")}
            onClose={() => setOpen(false)}
            closeOnBackdrop
            className="flex items-start justify-center bg-ink/60 p-3 pt-[8svh] md:pt-[12svh]"
            panelClass="paper rise w-full max-w-[560px] shadow-xl"
          >
            <SearchPanel onClose={() => setOpen(false)} />
          </Dialog>,
          document.body,
        )}
    </>
  );
}
