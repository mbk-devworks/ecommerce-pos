"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { LoadingOverlay } from "@/components/loading-overlay";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const LS_TOKEN = "pos_token";
const LS_REFRESH = "pos_refresh_token";
const LS_STORE = "pos_store_id";

type Store = { id: string; name: string; slug: string };

type Product = {
  id: string;
  name: string;
  sku: string;
  priceCents: number;
  stock?: { total: number; status: string };
};

type PosOrderItem = {
  sku: string;
  productName: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
};

type PosOrder = {
  id: string;
  orderNumber: string;
  totalCents: number;
  subtotalCents: number;
  createdAt: string;
  customerEmail: string;
  customerName?: string | null;
  paymentMethod: string;
  items: PosOrderItem[];
};

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function printReceipt(order: PosOrder, storeLabel: string) {
  const w = window.open("", "_blank", "width=420,height=640");
  if (!w) return;
  const rows = order.items
    .map(
      (i) =>
        `<tr><td>${escapeHtml(i.productName)}</td><td style="text-align:right">${i.quantity}</td><td style="text-align:right">${(i.lineTotalCents / 100).toFixed(2)}</td></tr>`
    )
    .join("");
  const sub = (order.subtotalCents / 100).toFixed(2);
  const total = (order.totalCents / 100).toFixed(2);
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Receipt ${escapeHtml(order.orderNumber)}</title>
<style>body{font-family:system-ui,sans-serif;padding:20px;max-width:380px;margin:0 auto;color:#111}
h1{font-size:14px;font-weight:600;margin:0 0 8px} .muted{color:#555;font-size:12px} table{width:100%;border-collapse:collapse;font-size:13px;margin-top:12px} th{text-align:left;font-size:11px;text-transform:uppercase;color:#666;padding:6px 0;border-bottom:1px solid #ccc} td{padding:8px 0;border-bottom:1px solid #eee} .tot{margin-top:16px;font-size:15px}</style></head><body>
<h1>${escapeHtml(storeLabel)}</h1>
<p class="muted">Order ${escapeHtml(order.orderNumber)}<br/>${escapeHtml(new Date(order.createdAt).toLocaleString())}</p>
<table><thead><tr><th>Item</th><th style="text-align:right">Qty</th><th style="text-align:right">$</th></tr></thead><tbody>${rows}</tbody></table>
<p class="muted">Subtotal $${sub}</p>
<p class="tot">Total <strong>$${total}</strong> · ${escapeHtml(order.paymentMethod)}</p>
<p class="muted">${escapeHtml(order.customerEmail)}${order.customerName ? ` · ${escapeHtml(order.customerName)}` : ""}</p>
<script>addEventListener("load",function(){setTimeout(function(){print();},200);});</script>
</body></html>`);
  w.document.close();
}

function parseJsonErr(text: string): string {
  try {
    const j = JSON.parse(text) as { error?: string };
    return j.error ?? text;
  } catch {
    return text || "Request failed";
  }
}

export default function PosPage() {
  const [token, setToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [storesLoading, setStoresLoading] = useState(false);
  const [storeId, setStoreId] = useState("");
  const [email, setEmail] = useState("admin@ecommerce.com");
  const [password, setPassword] = useState("Admin12345678!");
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<{ id: string; name: string; priceCents: number; qty: number }[]>([]);
  const [q, setQ] = useState("");
  const [walkInEmail, setWalkInEmail] = useState("");
  const [walkInName, setWalkInName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [lastOrder, setLastOrder] = useState<PosOrder | null>(null);
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [productsLoading, setProductsLoading] = useState(false);

  const clearSession = useCallback(() => {
    localStorage.removeItem(LS_TOKEN);
    localStorage.removeItem(LS_REFRESH);
    setToken(null);
    setRefreshToken(null);
    setStores([]);
    setStoreId("");
    localStorage.removeItem(LS_STORE);
  }, []);

  /** Refresh access token; returns new access or null. */
  const tryRefresh = useCallback(async (rt: string | null): Promise<string | null> => {
    if (!rt) return null;
    const res = await fetch(`${API}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ refreshToken: rt }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { accessToken: string };
    localStorage.setItem(LS_TOKEN, data.accessToken);
    setToken(data.accessToken);
    return data.accessToken;
  }, []);

  const fetchStores = useCallback(
    async (access: string): Promise<{ ok: boolean; list: Store[] }> => {
      const res = await fetch(`${API}/stores/mine`, {
        headers: { Authorization: `Bearer ${access}` },
        credentials: "include",
      });
      if (res.status === 401) {
        const next = await tryRefresh(refreshToken ?? localStorage.getItem(LS_REFRESH));
        if (!next) return { ok: false, list: [] };
        const retry = await fetch(`${API}/stores/mine`, {
          headers: { Authorization: `Bearer ${next}` },
          credentials: "include",
        });
        if (!retry.ok) return { ok: false, list: [] };
        return { ok: true, list: (await retry.json()) as Store[] };
      }
      if (!res.ok) return { ok: false, list: [] };
      return { ok: true, list: (await res.json()) as Store[] };
    },
    [tryRefresh, refreshToken]
  );

  const applyStoreList = useCallback((list: Store[]) => {
    setStores(list);
    const saved = localStorage.getItem(LS_STORE);
    const pick = (saved && list.some((s) => s.id === saved) ? saved : list[0]?.id) ?? "";
    setStoreId(pick);
    if (pick) localStorage.setItem(LS_STORE, pick);
    else localStorage.removeItem(LS_STORE);
  }, []);

  useEffect(() => {
    const t = localStorage.getItem(LS_TOKEN);
    const rt = localStorage.getItem(LS_REFRESH);
    setToken(t);
    setRefreshToken(rt);
  }, []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      setStoresLoading(true);
      setErr(null);
      const { ok, list } = await fetchStores(token);
      if (cancelled) return;
      setStoresLoading(false);
      if (!ok) {
        clearSession();
        const m = "Session expired or unauthorized. Sign in again.";
        setErr(m);
        toast.error(m);
        return;
      }
      applyStoreList(list);
    })();
    return () => {
      cancelled = true;
    };
  }, [token, fetchStores, applyStoreList, clearSession]);

  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}): Promise<Response> => {
      const t = token ?? localStorage.getItem(LS_TOKEN);
      const rt = refreshToken ?? localStorage.getItem(LS_REFRESH);
      const headers = new Headers(init.headers);
      if (t) headers.set("Authorization", `Bearer ${t}`);
      if (!headers.has("Content-Type") && init.body && typeof init.body === "string") {
        headers.set("Content-Type", "application/json");
      }
      let res = await fetch(url, { ...init, headers, credentials: "include" });
      if (res.status !== 401) return res;
      const next = await tryRefresh(rt);
      if (!next) return res;
      const h2 = new Headers(init.headers);
      h2.set("Authorization", `Bearer ${next}`);
      if (!h2.has("Content-Type") && init.body && typeof init.body === "string") {
        h2.set("Content-Type", "application/json");
      }
      return fetch(url, { ...init, headers: h2, credentials: "include" });
    },
    [token, refreshToken, tryRefresh]
  );

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setLoginErr(null);
    setLoginSubmitting(true);
    try {
      const res = await fetch(`${API}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });
      const text = await res.text();
      if (!res.ok) {
        const m = parseJsonErr(text);
        setLoginErr(m);
        toast.error(m);
        return;
      }
      const data = JSON.parse(text) as { accessToken: string; refreshToken?: string };
      localStorage.setItem(LS_TOKEN, data.accessToken);
      if (data.refreshToken) {
        localStorage.setItem(LS_REFRESH, data.refreshToken);
        setRefreshToken(data.refreshToken);
      }
      setToken(data.accessToken);

      const mine = await fetch(`${API}/stores/mine`, {
        headers: { Authorization: `Bearer ${data.accessToken}` },
        credentials: "include",
      });
      const mineText = await mine.text();
      if (!mine.ok) {
        const m = parseJsonErr(mineText) || "Could not load your stores.";
        setLoginErr(m);
        toast.error(m);
        clearSession();
        return;
      }
      const list = JSON.parse(mineText) as Store[];
      applyStoreList(list);
      if (list.length === 0) {
        const m = "Your account has no store access. Ask an admin to assign Cashier (or higher) on a store.";
        setLoginErr(m);
        toast.warning(m);
      } else {
        toast.success("Signed in");
      }
    } catch {
      const m = "Sign in failed";
      setLoginErr(m);
      toast.error(m);
    } finally {
      setLoginSubmitting(false);
    }
  }

  async function loadProducts() {
    if (!token || !storeId) return;
    setErr(null);
    setProductsLoading(true);
    try {
      const res = await authFetch(`${API}/stores/${storeId}/pos/products?q=${encodeURIComponent(q)}`);
      if (res.ok) {
        setProducts(await res.json());
      } else {
        const m = parseJsonErr(await res.text());
        setErr(m);
        toast.error(m);
      }
    } finally {
      setProductsLoading(false);
    }
  }

  function addLine(p: Product) {
    setCart((c) => {
      const i = c.findIndex((x) => x.id === p.id);
      if (i === -1) return [...c, { id: p.id, name: p.name, priceCents: p.priceCents, qty: 1 }];
      const n = [...c];
      n[i] = { ...n[i], qty: n[i].qty + 1 };
      return n;
    });
    setLastOrder(null);
    setMsg(null);
  }

  function setLineQty(id: string, qty: number) {
    if (qty < 1) {
      setCart((c) => c.filter((x) => x.id !== id));
      return;
    }
    setCart((c) => c.map((x) => (x.id === id ? { ...x, qty } : x)));
    setLastOrder(null);
  }

  async function completeCashSale() {
    if (!token || !storeId || cart.length === 0) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await authFetch(`${API}/stores/${storeId}/pos/sale`, {
        method: "POST",
        body: JSON.stringify({
          lines: cart.map((l) => ({ productId: l.id, quantity: l.qty })),
          paymentMethod: "CASH",
          ...(walkInEmail.trim() ? { customerEmail: walkInEmail.trim() } : {}),
          ...(walkInName.trim() ? { customerName: walkInName.trim() } : {}),
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        const m = parseJsonErr(text);
        setErr(m);
        toast.error(m);
        return;
      }
      const order = JSON.parse(text) as PosOrder;
      setLastOrder(order);
      setMsg(`Sale complete — ${order.orderNumber}`);
      toast.success(`Sale recorded — ${order.orderNumber}`);
      setCart([]);
      setWalkInEmail("");
      setWalkInName("");
    } catch {
      setErr("Network error");
      toast.error("Network error");
    } finally {
      setBusy(false);
    }
  }

  const subtotal = cart.reduce((s, l) => s + l.priceCents * l.qty, 0);

  if (!token) {
    return (
      <div className="relative mx-auto flex max-w-md flex-col gap-4 p-8">
        <LoadingOverlay show={loginSubmitting} label="Signing in…" />
        <h1 className="text-xl font-semibold">POS — Sign in</h1>
        <p className="text-sm text-neutral-500">Use a user with Cashier, Manager, or Store admin on this store.</p>
        {err && <p className="text-sm text-amber-500">{err}</p>}
        <form onSubmit={login} className="flex flex-col gap-2">
          <input
            className="rounded border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            type="password"
            className="rounded border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {loginErr && <p className="text-sm text-rose-400">{loginErr}</p>}
          <button
            type="submit"
            disabled={loginSubmitting}
            className="rounded-full bg-white px-4 py-2 text-sm font-medium text-neutral-900 disabled:opacity-50"
          >
            {loginSubmitting ? "Signing in…" : "Login"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="relative grid min-h-screen lg:grid-cols-2">
      <LoadingOverlay show={!!token && storesLoading} label="Loading stores…" />
      <LoadingOverlay show={productsLoading} label="Searching products…" />
      <LoadingOverlay show={busy} label="Recording sale…" />
      <div className="border-r border-neutral-800 p-6">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <label htmlFor="pos-store" className="text-xs font-medium uppercase tracking-wide text-neutral-400">
            Store
          </label>
          <div className="relative min-w-0 sm:min-w-[14rem]">
            <select
              id="pos-store"
              value={storeId}
              disabled={storesLoading || stores.length === 0}
              onChange={(e) => {
                const v = e.target.value;
                setStoreId(v);
                if (v) localStorage.setItem(LS_STORE, v);
                else localStorage.removeItem(LS_STORE);
                setProducts([]);
                setCart([]);
              }}
              className="w-full appearance-none rounded-lg border border-neutral-600 bg-neutral-900 py-2.5 pl-3 pr-9 text-sm font-medium text-neutral-100 shadow-sm outline-none ring-offset-2 ring-offset-neutral-950 focus-visible:ring-2 focus-visible:ring-neutral-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {stores.length === 0 && !storesLoading ? (
                <option value="">No stores</option>
              ) : (
                <>
                  <option value="" className="bg-neutral-950 text-neutral-100">
                    {storesLoading ? "Loading…" : "Select a store…"}
                  </option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.id} className="bg-neutral-950 text-neutral-100">
                      {s.name} ({s.slug})
                    </option>
                  ))}
                </>
              )}
            </select>
            <span
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400"
              aria-hidden
            >
              ▼
            </span>
          </div>
          {storesLoading && <span className="text-xs text-neutral-500">Loading stores…</span>}
          {!storesLoading && stores.length === 0 && (
            <span className="text-xs text-amber-500">No stores for this account.</span>
          )}
        </div>
        <div className="flex gap-2">
          <input
            className="flex-1 rounded border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500"
            placeholder="Search SKU / name"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button
            type="button"
            onClick={() => void loadProducts()}
            disabled={!storeId || storesLoading || productsLoading}
            className="shrink-0 rounded-full bg-white px-4 py-2 text-sm font-medium text-neutral-900 disabled:opacity-40"
          >
            {productsLoading ? "Searching…" : "Search"}
          </button>
        </div>
        <ul className="mt-4 space-y-2">
          {products.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => addLine(p)}
                className="w-full rounded-lg border border-neutral-800 px-3 py-2 text-left text-sm text-neutral-100 hover:bg-neutral-900"
              >
                <span className="font-medium">{p.name}</span>{" "}
                <span className="text-neutral-500">
                  {p.sku} · ${(p.priceCents / 100).toFixed(2)}
                  {p.stock != null && <span className="ml-2">· stock {p.stock.total}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="p-6">
        <h2 className="text-lg font-semibold">Ticket</h2>
        <ul className="mt-4 space-y-2 text-sm">
          {cart.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 py-2">
              <span className="text-neutral-100">
                {l.name} ×{" "}
                <input
                  type="number"
                  min={1}
                  className="w-14 rounded border border-neutral-700 bg-neutral-900 px-1 text-center text-xs text-neutral-100"
                  value={l.qty}
                  onChange={(e) => setLineQty(l.id, Number(e.target.value))}
                />
              </span>
              <span className="text-neutral-100">${((l.priceCents * l.qty) / 100).toFixed(2)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-lg font-semibold text-neutral-100">Subtotal ${(subtotal / 100).toFixed(2)}</p>

        <div className="mt-6 space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">Walk-in (optional)</p>
          <input
            className="w-full rounded border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500"
            placeholder="Customer email"
            value={walkInEmail}
            onChange={(e) => setWalkInEmail(e.target.value)}
          />
          <input
            className="w-full rounded border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500"
            placeholder="Customer name"
            value={walkInName}
            onChange={(e) => setWalkInName(e.target.value)}
          />
        </div>

        {msg && <p className="mt-4 text-sm text-emerald-500">{msg}</p>}
        {err && <p className="mt-2 text-sm text-rose-500">{err}</p>}
        {lastOrder && (
          <div className="mt-2 space-y-2">
            <p className="text-xs text-neutral-500">
              Order ID {lastOrder.id.slice(-8)} · {lastOrder.items.length} line(s)
            </p>
            <button
              type="button"
              className="rounded-full border border-neutral-600 px-4 py-2 text-sm text-neutral-200 hover:bg-neutral-900"
              onClick={() => {
                const label = stores.find((s) => s.id === storeId)?.name ?? "Point of sale";
                printReceipt(lastOrder, label);
              }}
            >
              Print receipt
            </button>
          </div>
        )}

        <button
          type="button"
          disabled={busy || cart.length === 0}
          onClick={completeCashSale}
          className="mt-6 w-full rounded-full bg-emerald-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-40"
        >
          {busy ? "Recording…" : "Complete cash sale"}
        </button>

        <p className="mt-4 text-xs text-neutral-500">
          Card-present / Stripe Terminal can call the same checkout API later; this path records cash immediately.
        </p>
        <button
          type="button"
          className="mt-6 text-sm text-neutral-400 underline"
          onClick={() => {
            clearSession();
            setProducts([]);
            setCart([]);
            setErr(null);
            setMsg(null);
            setLoginErr(null);
          }}
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
