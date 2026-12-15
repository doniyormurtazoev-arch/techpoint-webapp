"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatOrderStatus, formatSum } from "@/lib/orderStatus";

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData?: string;
        ready?: () => void;
        expand?: () => void;
        setHeaderColor?: (color: string) => void;
        setBackgroundColor?: (color: string) => void;
        initDataUnsafe?: {
          user?: {
            id?: number;
            first_name?: string;
            last_name?: string;
            username?: string;
          };
        };
      };
    };
  }
}

type Category = {
  id: string;
  name: string;
  active: boolean;
  sort: number;
};

type Product = {
  id: string;
  category: string;
  title: string;
  price: number;
  status: string;
  description: string;
  image: string;
  active: boolean;
};

type CartItem = Product & {
  qty: number;
};

type TelegramUser = {
  id?: number;
  first_name?: string;
  last_name?: string;
  username?: string;
};

type MyOrder = {
  trackCode: string;
  createdAt: string;
  items: string;
  total: string;
  status: string;
};

type Tab = "home" | "catalog" | "cart" | "profile";

const STORAGE_KEYS = {
  cart: "techpoint_cart",
  name: "techpoint_name",
  phone: "techpoint_phone",
  orders: "techpoint_orders",
  tgUser: "techpoint_tg_user",
};

function parseTelegramUserFromRaw(raw: string): TelegramUser | null {
  if (!raw) return null;
  try {
    const params = new URLSearchParams(raw.replace(/^[?#]/, ""));
    const tgWebAppData = params.get("tgWebAppData");
    const dataParams = tgWebAppData
      ? new URLSearchParams(tgWebAppData)
      : params;
    const userJson = dataParams.get("user");
    if (userJson) {
      const parsed = JSON.parse(userJson);
      if (parsed && parsed.id) return parsed as TelegramUser;
    }
    const tgid = dataParams.get("tgid");
    if (tgid && /^\d+$/.test(tgid)) {
      return {
        id: Number(tgid),
        username: dataParams.get("tguser") || undefined,
      };
    }
  } catch {
    // Ignore malformed hash/query
  }
  return null;
}

function extractTelegramUser(): TelegramUser | null {
  if (typeof window === "undefined") return null;

  const webAppUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (webAppUser?.id) return webAppUser;

  const initData = window.Telegram?.WebApp?.initData;
  if (initData) {
    const fromInitData = parseTelegramUserFromRaw(initData);
    if (fromInitData?.id) return fromInitData;
  }

  const fromHash = parseTelegramUserFromRaw(window.location.hash || "");
  if (fromHash?.id) return fromHash;

  const fromSearch = parseTelegramUserFromRaw(window.location.search || "");
  if (fromSearch?.id) return fromSearch;

  try {
    const cached = localStorage.getItem(STORAGE_KEYS.tgUser);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed?.id) return parsed as TelegramUser;
    }
  } catch {
    // Ignore storage errors
  }

  return null;
}

export default function Home() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [search, setSearch] = useState("");

  const [cart, setCart] = useState<CartItem[]>([]);
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  const [tgUser, setTgUser] = useState<TelegramUser | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [delivery, setDelivery] = useState("Доставка по городу");
  const [payment, setPayment] = useState("50% предоплата / 50% при получении");
  const [comment, setComment] = useState("");

  const [activeTab, setActiveTab] = useState<Tab>("home");
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadingOrder, setLoadingOrder] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );
  const [lastTrackCode, setLastTrackCode] = useState("");
  const [myOrders, setMyOrders] = useState<MyOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  const showToast = useCallback(
    (text: string, type: "ok" | "err" = "ok", duration = 2200) => {
      setToast({ type, text });
      setTimeout(() => {
        setToast((prev) => (prev?.text === text ? null : prev));
      }, duration);
    },
    []
  );

  const formatPrice = (price: number) =>
    `${new Intl.NumberFormat("ru-RU").format(price)} сум`;

  const readLocalOrders = (): MyOrder[] => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.orders);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const loadMyOrders = useCallback(async (telegramId?: number) => {
    const localOrders = readLocalOrders();
    if (localOrders.length > 0) {
      setMyOrders(localOrders);
    }

    const trackCodes = localOrders.map((o) => o.trackCode).filter(Boolean);
    if (!telegramId && trackCodes.length === 0) return;

    try {
      setLoadingOrders(true);
      const params = new URLSearchParams();
      if (telegramId) params.set("telegramId", String(telegramId));
      if (trackCodes.length > 0) params.set("trackCodes", trackCodes.join(","));

      const res = await fetch(`/api/my-orders?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      const serverOrders: MyOrder[] = Array.isArray(data.orders)
        ? data.orders
        : [];

      const mergedMap = new Map<string, MyOrder>();
      for (const o of serverOrders) {
        if (o.trackCode) mergedMap.set(o.trackCode, o);
      }
      for (const o of localOrders) {
        if (o.trackCode && !mergedMap.has(o.trackCode)) {
          mergedMap.set(o.trackCode, o);
        }
      }
      const merged = Array.from(mergedMap.values());
      setMyOrders(merged);
      try {
        localStorage.setItem(STORAGE_KEYS.orders, JSON.stringify(merged));
      } catch {
        // Ignore storage errors
      }
    } catch (err) {
      console.error("Failed to load orders:", err);
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  useEffect(() => {
    try {
      const savedCart = localStorage.getItem(STORAGE_KEYS.cart);
      if (savedCart) {
        const parsed = JSON.parse(savedCart);
        if (Array.isArray(parsed)) setCart(parsed);
      }
      const savedName = localStorage.getItem(STORAGE_KEYS.name);
      if (savedName) setName(savedName);
      const savedPhone = localStorage.getItem(STORAGE_KEYS.phone);
      if (savedPhone) setPhone(savedPhone);
    } catch {
      // Ignore storage errors in restricted webviews
    }

    const syncTelegramUser = () => {
      const tg = window.Telegram?.WebApp;
      tg?.ready?.();
      tg?.expand?.();
      tg?.setHeaderColor?.("#0b0b0c");
      tg?.setBackgroundColor?.("#0b0b0c");

      const user = extractTelegramUser();
      if (user?.id) {
        setTgUser(user);
        try {
          localStorage.setItem(STORAGE_KEYS.tgUser, JSON.stringify(user));
        } catch {
          // Ignore storage errors
        }
        setName((prev) => {
          if (prev) return prev;
          return [user.first_name, user.last_name].filter(Boolean).join(" ");
        });
        loadMyOrders(user.id);
        return true;
      }
      return false;
    };

    const found = syncTelegramUser();
    if (!found) {
      loadMyOrders(undefined);
    }

    const t1 = setTimeout(syncTelegramUser, 300);
    const t2 = setTimeout(syncTelegramUser, 1000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [loadMyOrders]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.cart, JSON.stringify(cart));
    } catch {
      // Ignore storage errors
    }
  }, [cart]);

  useEffect(() => {
    try {
      if (name) localStorage.setItem(STORAGE_KEYS.name, name);
      if (phone) localStorage.setItem(STORAGE_KEYS.phone, phone);
    } catch {
      // Ignore storage errors
    }
  }, [name, phone]);

  useEffect(() => {
    const loadCatalog = async () => {
      try {
        setLoadingCatalog(true);
        const res = await fetch("/api/catalog", { cache: "no-store" });
        const data = await res.json();

        if (!res.ok) {
          showToast("Не удалось загрузить каталог", "err", 3500);
          return;
        }

        setCategories(data.categories || []);
        setProducts(data.products || []);

        const initialQty: Record<string, number> = {};
        (data.products || []).forEach((p: Product) => {
          initialQty[p.id] = 1;
        });
        setQtyMap(initialQty);
      } catch (error) {
        console.error(error);
        showToast("Ошибка подключения к каталогу", "err", 3500);
      } finally {
        setLoadingCatalog(false);
      }
    };

    loadCatalog();
  }, [showToast]);

  const featuredProducts = useMemo(() => products.slice(0, 4), [products]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchesCategory =
        selectedCategory === "all" || p.category === selectedCategory;

      const matchesSearch =
        !search.trim() ||
        p.title.toLowerCase().includes(search.toLowerCase()) ||
        p.description.toLowerCase().includes(search.toLowerCase());

      return matchesCategory && matchesSearch;
    });
  }, [products, selectedCategory, search]);

  const totalItems = useMemo(
    () => cart.reduce((sum, item) => sum + item.qty, 0),
    [cart]
  );

  const totalPrice = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.qty, 0),
    [cart]
  );

  const decreaseQty = (productId: string) => {
    setQtyMap((prev) => ({
      ...prev,
      [productId]: Math.max(1, (prev[productId] || 1) - 1),
    }));
  };

  const increaseQty = (productId: string) => {
    setQtyMap((prev) => ({
      ...prev,
      [productId]: (prev[productId] || 1) + 1,
    }));
  };

  const addToCart = (product: Product) => {
    const qtyToAdd = qtyMap[product.id] || 1;

    setCart((prev) => {
      const existing = prev.find((item) => item.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.id === product.id
            ? { ...item, qty: item.qty + qtyToAdd }
            : item
        );
      }
      return [...prev, { ...product, qty: qtyToAdd }];
    });

    setLastTrackCode("");
    showToast(`Добавлено: ${product.title} x${qtyToAdd}`);
  };

  const changeCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.id === productId ? { ...item, qty: item.qty + delta } : item
        )
        .filter((item) => item.qty > 0)
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.id !== productId));
  };

  const clearCart = () => {
    setCart([]);
  };

  const buyNow = (product: Product) => {
    const qtyToAdd = qtyMap[product.id] || 1;
    setCart([{ ...product, qty: qtyToAdd }]);
    setLastTrackCode("");
    setSelectedProduct(null);
    setActiveTab("cart");
  };

  const sendOrder = async () => {
    if (cart.length === 0) {
      showToast("Корзина пустая", "err");
      return;
    }

    if (!name.trim()) {
      showToast("Введите ваше имя", "err");
      return;
    }

    if (!phone.trim()) {
      showToast("Введите номер телефона", "err");
      return;
    }

    try {
      setLoadingOrder(true);

      const hash = window.location.hash || "";
      const hashParams = new URLSearchParams(hash.replace("#", ""));
      const urlTelegramId = hashParams.get("tgid") || "";
      const liveUser = extractTelegramUser() || tgUser;

      const payload = {
        items: cart.map((item) => ({
          id: item.id,
          title: item.title,
          price: item.price,
          qty: item.qty,
          status: item.status,
        })),
        totalItems,
        totalPrice,
        initData: window.Telegram?.WebApp?.initData || "",
        customer: {
          id: liveUser?.id || urlTelegramId || "",
          first_name: liveUser?.first_name || "",
          last_name: liveUser?.last_name || "",
          username: liveUser?.username || "",
        },
        form: {
          name: name.trim(),
          phone: phone.trim(),
          delivery,
          payment,
          comment: comment.trim(),
        },
      };

      const res = await fetch("/api/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        showToast(data?.error || "Ошибка оформления заказа", "err", 3500);
        return;
      }

      const trackCode = data.trackCode || `TP-${Date.now()}`;
      const placedOrder: MyOrder = {
        trackCode,
        createdAt: new Date().toISOString(),
        items: cart.map((i) => `${i.title} x${i.qty}`).join(", "),
        total: String(totalPrice),
        status: "new",
      };

      const existingLocal = readLocalOrders().filter(
        (o) => o.trackCode !== trackCode
      );
      const updatedOrders = [placedOrder, ...existingLocal];
      setMyOrders(updatedOrders);
      try {
        localStorage.setItem(STORAGE_KEYS.orders, JSON.stringify(updatedOrders));
      } catch {
        // Ignore storage errors
      }

      setCart([]);
      setComment("");
      setLastTrackCode(trackCode);
      showToast("Заказ успешно оформлен!", "ok", 3000);
      loadMyOrders(tgUser?.id);
    } catch (error) {
      console.error(error);
      showToast("Не удалось отправить заказ", "err", 3000);
    } finally {
      setLoadingOrder(false);
    }
  };

  const copyTrackCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      showToast("Трек-код скопирован");
    } catch {
      showToast(`Трек-код: ${code}`);
    }
  };

  const shellStyle: React.CSSProperties = {
    minHeight: "100vh",
    background:
      "linear-gradient(180deg, #0b0b0c 0%, #141414 45%, #1c1c1f 100%)",
    padding: 16,
    paddingBottom: 96,
    fontFamily:
      "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
    color: "white",
  };

  const glassStyle: React.CSSProperties = {
    background: "rgba(255,255,255,0.07)",
    border: "1px solid rgba(255,255,255,0.09)",
    backdropFilter: "blur(10px)",
    borderRadius: 22,
  };

  const sectionTitleStyle: React.CSSProperties = {
    fontSize: 22,
    fontWeight: 900,
    marginBottom: 14,
    color: "#ffffff",
    letterSpacing: "-0.02em",
  };

  const whiteCardStyle: React.CSSProperties = {
    background: "#ffffff",
    color: "#111827",
    borderRadius: 20,
    padding: 14,
    boxShadow: "0 10px 30px rgba(0,0,0,0.16)",
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: 13,
    marginBottom: 10,
    borderRadius: 14,
    border: "1px solid #d1d5db",
    fontSize: 15,
    boxSizing: "border-box",
    background: "#ffffff",
    color: "#111827",
  };

  const statusStyle = (status: string): React.CSSProperties => ({
    display: "inline-block",
    background: status === "В наличии" ? "#dcfce7" : "#fef3c7",
    color: status === "В наличии" ? "#166534" : "#92400e",
    borderRadius: 999,
    padding: "5px 10px",
    fontSize: 11,
    fontWeight: 800,
    marginBottom: 8,
  });

  const categoryCountMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of products) {
      map[p.category] = (map[p.category] || 0) + 1;
    }
    return map;
  }, [products]);

  const renderCategoryIcon = (nameOrId: string) => {
    const key = nameOrId.toLowerCase();
    const common = {
      width: 18,
      height: 18,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 2,
      strokeLinecap: "round" as const,
      strokeLinejoin: "round" as const,
    };

    if (key.includes("мыш")) {
      return (
        <svg {...common}>
          <rect x="6" y="3" width="12" height="18" rx="6" />
          <path d="M12 7v4" />
        </svg>
      );
    }
    if (key.includes("клав")) {
      return (
        <svg {...common}>
          <rect x="2" y="6" width="20" height="12" rx="2" />
          <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />
        </svg>
      );
    }
    if (key.includes("науш")) {
      return (
        <svg {...common}>
          <path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3" />
        </svg>
      );
    }
    if (key.includes("озу") || key.includes("пам")) {
      return (
        <svg {...common}>
          <rect x="3" y="7" width="18" height="10" rx="2" />
          <path d="M7 7v4M11 7v4M15 7v4M7 17v2M12 17v2M17 17v2" />
        </svg>
      );
    }
    if (key.includes("видео") || key.includes("gpu")) {
      return (
        <svg {...common}>
          <rect x="2" y="6" width="20" height="12" rx="2" />
          <circle cx="9" cy="12" r="2.5" />
          <circle cx="16" cy="12" r="2.5" />
        </svg>
      );
    }
    return (
      <svg {...common}>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    );
  };

  const renderNavIcon = (tab: Tab) => {
    const common = {
      width: 20,
      height: 20,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 2,
      strokeLinecap: "round" as const,
      strokeLinejoin: "round" as const,
    };

    if (tab === "home") {
      return (
        <svg {...common}>
          <path d="M3 10.5L12 3l9 7.5" />
          <path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" />
        </svg>
      );
    }
    if (tab === "catalog") {
      return (
        <svg {...common}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    }
    if (tab === "cart") {
      return (
        <svg {...common}>
          <circle cx="9" cy="20" r="1.5" />
          <circle cx="17" cy="20" r="1.5" />
          <path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L21 8H7" />
        </svg>
      );
    }
    return (
      <svg {...common}>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 20a8 8 0 0 1 16 0" />
      </svg>
    );
  };

  const renderHome = () => (
    <>
      <section style={{ marginBottom: 20 }}>
        <div
          style={{
            background:
              "linear-gradient(135deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.04) 100%)",
            border: "1px solid rgba(255,255,255,0.12)",
            borderRadius: 20,
            padding: 16,
            boxShadow: "0 10px 28px rgba(0,0,0,0.22)",
          }}
        >
          <div
            style={{
              fontSize: 17,
              fontWeight: 800,
              color: "#ffffff",
              lineHeight: 1.35,
              marginBottom: 4,
            }}
          >
            Техника, комплектующие и аксессуары
          </div>
          <div
            style={{
              fontSize: 13,
              color: "#a1a1aa",
              lineHeight: 1.4,
              marginBottom: 14,
            }}
          >
            Быстрый заказ онлайн и доставка по Узбекистану
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={() => {
                setSelectedCategory("all");
                setActiveTab("catalog");
              }}
              style={{
                flex: 1,
                padding: "11px 14px",
                border: "none",
                borderRadius: 13,
                background: "#ffffff",
                color: "#111827",
                fontWeight: 800,
                fontSize: 14,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
              }}
            >
              <span>Открыть каталог</span>
              <span>→</span>
            </button>

            <button
              onClick={() => {
                setSelectedCategory("all");
                setActiveTab("catalog");
              }}
              aria-label="Поиск в каталоге"
              style={{
                padding: "11px 14px",
                border: "1px solid rgba(255,255,255,0.16)",
                borderRadius: 13,
                background: "rgba(255,255,255,0.08)",
                color: "#ffffff",
                fontWeight: 700,
                fontSize: 14,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <span>Поиск</span>
            </button>
          </div>
        </div>
      </section>

      <section style={{ marginBottom: 22 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <div style={{ ...sectionTitleStyle, marginBottom: 0 }}>Категории</div>
          <button
            onClick={() => {
              setSelectedCategory("all");
              setActiveTab("catalog");
            }}
            style={{
              background: "transparent",
              border: "none",
              color: "#a1a1aa",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
              padding: "4px 2px",
            }}
          >
            Все →
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 10,
          }}
        >
          {categories.map((cat) => {
            const count = categoryCountMap[cat.id] || 0;
            return (
              <button
                key={cat.id}
                onClick={() => {
                  setSelectedCategory(cat.id);
                  setActiveTab("catalog");
                }}
                style={{
                  background: "rgba(255,255,255,0.07)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  color: "#ffffff",
                  padding: "12px 13px",
                  borderRadius: 16,
                  textAlign: "left",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    background: "rgba(255,255,255,0.1)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    color: "#ffffff",
                  }}
                >
                  {renderCategoryIcon(cat.name)}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontWeight: 800,
                      fontSize: 14,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {cat.name}
                  </div>
                  <div style={{ fontSize: 11, color: "#a1a1aa", marginTop: 1 }}>
                    {count > 0 ? `${count} шт.` : "Смотреть"}
                  </div>
                </div>
              </button>
            );
          })}

          {categories.length % 2 === 1 && (
            <button
              onClick={() => {
                setSelectedCategory("all");
                setActiveTab("catalog");
              }}
              style={{
                background: "rgba(255,255,255,0.04)",
                border: "1px dashed rgba(255,255,255,0.18)",
                color: "#e4e4e7",
                padding: "12px 13px",
                borderRadius: 16,
                textAlign: "left",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 10,
              }}
            >
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  background: "rgba(255,255,255,0.08)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                {renderCategoryIcon("all")}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 14 }}>Весь каталог</div>
                <div style={{ fontSize: 11, color: "#a1a1aa", marginTop: 1 }}>
                  {products.length > 0 ? `${products.length} товаров` : "Все →"}
                </div>
              </div>
            </button>
          )}
        </div>
      </section>

      <section style={{ marginBottom: 26 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <div style={{ ...sectionTitleStyle, marginBottom: 0 }}>Хиты</div>
          <button
            onClick={() => {
              setSelectedCategory("all");
              setActiveTab("catalog");
            }}
            style={{
              background: "transparent",
              border: "none",
              color: "#a1a1aa",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
              padding: "4px 2px",
            }}
          >
            Смотреть все →
          </button>
        </div>

        {loadingCatalog ? (
          <div style={{ color: "#d1d5db" }}>Загрузка каталога...</div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: 12,
            }}
          >
            {featuredProducts.map((p) => (
              <div key={p.id} style={whiteCardStyle}>
                <div
                  onClick={() => setSelectedProduct(p)}
                  style={{ cursor: "pointer" }}
                >
                  {p.image ? (
                    <img
                      src={p.image}
                      alt={p.title}
                      style={{
                        width: "100%",
                        height: 140,
                        objectFit: "cover",
                        borderRadius: 14,
                        marginBottom: 10,
                      }}
                    />
                  ) : null}

                  <div
                    style={{
                      fontWeight: 800,
                      fontSize: 15,
                      lineHeight: 1.3,
                      minHeight: 40,
                      marginBottom: 8,
                    }}
                  >
                    {p.title}
                  </div>
                </div>

                <div style={statusStyle(p.status)}>{p.status}</div>

                <div
                  style={{
                    fontWeight: 900,
                    fontSize: 16,
                    marginBottom: 10,
                  }}
                >
                  {formatPrice(p.price)}
                </div>

                <button
                  onClick={() => buyNow(p)}
                  style={{
                    width: "100%",
                    padding: 10,
                    border: "none",
                    borderRadius: 12,
                    background: "#111827",
                    color: "#fff",
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  Купить
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );

  const renderCatalog = () => (
    <>
      <section style={{ marginBottom: 16 }}>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Поиск товара"
          style={{
            width: "100%",
            padding: 14,
            borderRadius: 16,
            border: "1px solid #27272a",
            fontSize: 16,
            outline: "none",
            boxSizing: "border-box",
            background: "#ffffff",
            color: "#111827",
          }}
        />
      </section>

      <section style={{ marginBottom: 20 }}>
        <div style={sectionTitleStyle}>Каталог</div>

        <div
          style={{
            display: "flex",
            gap: 10,
            overflowX: "auto",
            paddingBottom: 4,
          }}
        >
          <button
            onClick={() => setSelectedCategory("all")}
            style={{
              padding: "10px 14px",
              borderRadius: 999,
              border: "none",
              cursor: "pointer",
              fontWeight: 800,
              background: selectedCategory === "all" ? "#fff" : "#27272a",
              color: selectedCategory === "all" ? "#111827" : "#fff",
              whiteSpace: "nowrap",
            }}
          >
            Все
          </button>

          {categories.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              style={{
                padding: "10px 14px",
                borderRadius: 999,
                border: "none",
                cursor: "pointer",
                fontWeight: 800,
                background: selectedCategory === cat.id ? "#fff" : "#27272a",
                color: selectedCategory === cat.id ? "#111827" : "#fff",
                whiteSpace: "nowrap",
              }}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </section>

      <section style={{ marginBottom: 26 }}>
        {loadingCatalog ? (
          <div style={{ color: "#d1d5db" }}>Загрузка каталога...</div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: 12,
            }}
          >
            {filteredProducts.map((p) => (
              <div key={p.id} style={whiteCardStyle}>
                <div
                  onClick={() => setSelectedProduct(p)}
                  style={{ cursor: "pointer" }}
                >
                  {p.image ? (
                    <img
                      src={p.image}
                      alt={p.title}
                      style={{
                        width: "100%",
                        height: 150,
                        objectFit: "cover",
                        borderRadius: 14,
                        marginBottom: 10,
                      }}
                    />
                  ) : null}

                  <div
                    style={{
                      fontWeight: 800,
                      fontSize: 15,
                      lineHeight: 1.3,
                      minHeight: 40,
                      marginBottom: 8,
                    }}
                  >
                    {p.title}
                  </div>
                </div>

                <div style={statusStyle(p.status)}>{p.status}</div>

                <div
                  onClick={() => setSelectedProduct(p)}
                  style={{
                    color: "#4b5563",
                    fontSize: 12,
                    lineHeight: 1.4,
                    minHeight: 34,
                    marginBottom: 8,
                    overflow: "hidden",
                    cursor: "pointer",
                  }}
                >
                  {p.description}
                </div>

                <div
                  style={{
                    fontWeight: 900,
                    fontSize: 16,
                    marginBottom: 10,
                  }}
                >
                  {formatPrice(p.price)}
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    marginBottom: 10,
                  }}
                >
                  <button
                    onClick={() => decreaseQty(p.id)}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 10,
                      border: "none",
                      background: "#e5e7eb",
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    -
                  </button>

                  <div
                    style={{
                      minWidth: 24,
                      textAlign: "center",
                      fontWeight: 800,
                    }}
                  >
                    {qtyMap[p.id] || 1}
                  </div>

                  <button
                    onClick={() => increaseQty(p.id)}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 10,
                      border: "none",
                      background: "#e5e7eb",
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    +
                  </button>
                </div>

                <div style={{ display: "grid", gap: 8 }}>
                  <button
                    onClick={() => addToCart(p)}
                    style={{
                      width: "100%",
                      padding: 10,
                      border: "none",
                      borderRadius: 12,
                      background: "#111827",
                      color: "#fff",
                      fontWeight: 800,
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    В корзину
                  </button>

                  <button
                    onClick={() => buyNow(p)}
                    style={{
                      width: "100%",
                      padding: 10,
                      border: "1px solid #d1d5db",
                      borderRadius: 12,
                      background: "#fff",
                      color: "#111827",
                      fontWeight: 800,
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    Купить сейчас
                  </button>
                </div>
              </div>
            ))}

            {!filteredProducts.length && (
              <div style={{ color: "#d1d5db" }}>Ничего не найдено</div>
            )}
          </div>
        )}
      </section>
    </>
  );

  const renderCart = () => (
    <section style={{ marginBottom: 20 }}>
      {lastTrackCode && (
        <div
          style={{
            ...whiteCardStyle,
            marginBottom: 16,
            border: "2px solid #16a34a",
          }}
        >
          <div style={{ fontWeight: 900, fontSize: 18, marginBottom: 6 }}>
            ✅ Заказ оформлен!
          </div>
          <div style={{ color: "#374151", fontSize: 14, marginBottom: 10 }}>
            Ваш трек-код для отслеживания:{" "}
            <strong style={{ color: "#111827" }}>{lastTrackCode}</strong>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button
              onClick={() => copyTrackCode(lastTrackCode)}
              style={{
                padding: 11,
                border: "1px solid #d1d5db",
                borderRadius: 12,
                background: "#f9fafb",
                color: "#111827",
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              Скопировать код
            </button>
            <button
              onClick={() => setActiveTab("profile")}
              style={{
                padding: 11,
                border: "none",
                borderRadius: 12,
                background: "#111827",
                color: "#ffffff",
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              Мои заказы
            </button>
          </div>
        </div>
      )}

      <div style={whiteCardStyle}>
        <h3
          style={{
            marginTop: 0,
            marginBottom: 14,
            fontSize: 22,
            fontWeight: 900,
          }}
        >
          Корзина
        </h3>

        {cart.length === 0 ? (
          <div>
            <p style={{ color: "#6b7280", margin: "0 0 14px 0" }}>Пока пусто</p>
            <button
              onClick={() => setActiveTab("catalog")}
              style={{
                width: "100%",
                padding: 12,
                border: "none",
                borderRadius: 12,
                background: "#111827",
                color: "#fff",
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              Выбрать товары
            </button>
          </div>
        ) : (
          <>
            <div style={{ display: "grid", gap: 10 }}>
              {cart.map((item, index) => (
                <div
                  key={item.id}
                  style={{
                    padding: 12,
                    borderRadius: 14,
                    background: "#f3f4f6",
                  }}
                >
                  <div style={{ fontWeight: 800, marginBottom: 6 }}>
                    {index + 1}. {item.title}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      marginBottom: 8,
                    }}
                  >
                    <button
                      onClick={() => changeCartQty(item.id, -1)}
                      style={{
                        width: 32,
                        height: 32,
                        border: "none",
                        borderRadius: 8,
                        background: "#e5e7eb",
                        fontWeight: 800,
                        cursor: "pointer",
                      }}
                    >
                      -
                    </button>

                    <span
                      style={{
                        minWidth: 20,
                        textAlign: "center",
                        fontWeight: 800,
                      }}
                    >
                      {item.qty}
                    </span>

                    <button
                      onClick={() => changeCartQty(item.id, 1)}
                      style={{
                        width: 32,
                        height: 32,
                        border: "none",
                        borderRadius: 8,
                        background: "#e5e7eb",
                        fontWeight: 800,
                        cursor: "pointer",
                      }}
                    >
                      +
                    </button>

                    <button
                      onClick={() => removeFromCart(item.id)}
                      style={{
                        marginLeft: "auto",
                        padding: "8px 12px",
                        border: "none",
                        borderRadius: 10,
                        background: "#111827",
                        color: "#fff",
                        cursor: "pointer",
                        fontWeight: 700,
                      }}
                    >
                      Удалить
                    </button>
                  </div>

                  <div style={{ fontWeight: 900 }}>
                    {formatPrice(item.price * item.qty)}
                  </div>
                </div>
              ))}
            </div>

            <hr
              style={{
                margin: "16px 0",
                border: 0,
                borderTop: "1px solid #d1d5db",
              }}
            />

            <div style={{ fontWeight: 900, fontSize: 16, marginBottom: 10 }}>
              Данные для заказа
            </div>

            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ваше имя *"
              style={inputStyle}
            />

            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Телефон (например, +998 90 123 45 67) *"
              type="tel"
              style={inputStyle}
            />

            <select
              value={delivery}
              onChange={(e) => setDelivery(e.target.value)}
              style={inputStyle}
            >
              <option value="Доставка по городу">Доставка по городу</option>
              <option value="Самовывоз">Самовывоз</option>
              <option value="Доставка по Узбекистану">
                Доставка по Узбекистану
              </option>
            </select>

            <select
              value={payment}
              onChange={(e) => setPayment(e.target.value)}
              style={inputStyle}
            >
              <option value="50% предоплата / 50% при получении">
                50% предоплата / 50% при получении
              </option>
              <option value="Click / Payme / перевод">
                Click / Payme / перевод
              </option>
              <option value="Наличными при получении">
                Наличными при получении
              </option>
            </select>

            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Адрес или комментарий к заказу"
              rows={3}
              style={{
                ...inputStyle,
                resize: "vertical",
                marginBottom: 14,
              }}
            />

            <div style={{ color: "#374151", marginBottom: 6 }}>
              Всего товаров: {totalItems}
            </div>
            <div
              style={{
                fontWeight: 900,
                fontSize: 20,
                marginBottom: 14,
              }}
            >
              Итого: {formatPrice(totalPrice)}
            </div>

            <div style={{ display: "grid", gap: 10 }}>
              <button
                onClick={sendOrder}
                disabled={loadingOrder}
                style={{
                  width: "100%",
                  padding: 16,
                  background: "#000000",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: 14,
                  fontSize: 16,
                  fontWeight: 900,
                  cursor: "pointer",
                  opacity: loadingOrder ? 0.7 : 1,
                }}
              >
                {loadingOrder
                  ? "Отправка..."
                  : `Оформить заказ (${totalItems})`}
              </button>

              <button
                onClick={clearCart}
                style={{
                  width: "100%",
                  padding: 14,
                  background: "#e5e7eb",
                  color: "#111827",
                  border: "none",
                  borderRadius: 14,
                  fontSize: 15,
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                Очистить корзину
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );

  const renderProfile = () => (
    <section style={{ marginBottom: 20, display: "grid", gap: 16 }}>
      <div style={whiteCardStyle}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            marginBottom: 12,
          }}
        >
          <h3 style={{ margin: 0, fontSize: 20, fontWeight: 900 }}>
            Мои заказы
          </h3>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button
              onClick={() => loadMyOrders(tgUser?.id)}
              disabled={loadingOrders}
              style={{
                padding: "6px 10px",
                borderRadius: 10,
                border: "1px solid #d1d5db",
                background: "#f9fafb",
                color: "#111827",
                fontSize: 12,
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              {loadingOrders ? "..." : "Обновить"}
            </button>
            <Link
              href="/order-status"
              style={{
                fontSize: 12,
                fontWeight: 800,
                color: "#111827",
                textDecoration: "underline",
              }}
            >
              По трек-коду
            </Link>
          </div>
        </div>

        {loadingOrders && myOrders.length === 0 ? (
          <div style={{ color: "#6b7280", fontSize: 14 }}>Загрузка...</div>
        ) : myOrders.length === 0 ? (
          <div style={{ color: "#6b7280", fontSize: 14 }}>
            У вас пока нет оформленных заказов. После оформления в корзине
            заказы сразу появятся здесь.
          </div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {myOrders.map((order) => (
              <div
                key={order.trackCode}
                style={{
                  background: "#f3f4f6",
                  borderRadius: 14,
                  padding: 12,
                  display: "grid",
                  gap: 6,
                  fontSize: 14,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    fontWeight: 900,
                  }}
                >
                  <span>{order.trackCode}</span>
                  <span style={{ fontSize: 13 }}>
                    {formatOrderStatus(order.status)}
                  </span>
                </div>
                {order.items && (
                  <div style={{ color: "#4b5563", fontSize: 13 }}>
                    {order.items}
                  </div>
                )}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginTop: 2,
                  }}
                >
                  <div style={{ fontWeight: 800 }}>
                    Сумма: {formatSum(order.total)}
                  </div>
                  <Link
                    href={`/order-status?trackCode=${encodeURIComponent(order.trackCode)}`}
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      color: "#111827",
                      textDecoration: "underline",
                    }}
                  >
                    Статус →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={whiteCardStyle}>
        <h3
          style={{
            marginTop: 0,
            marginBottom: 14,
            fontSize: 19,
            fontWeight: 900,
          }}
        >
          Мои данные
        </h3>

        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ваше имя"
          style={inputStyle}
        />

        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="Телефон"
          type="tel"
          style={inputStyle}
        />

        <div
          style={{
            background: "#f3f4f6",
            borderRadius: 14,
            padding: 14,
            color: "#374151",
          }}
        >
          <div style={{ fontWeight: 900, marginBottom: 8 }}>
            Данные Telegram
          </div>
          <div>ID: {tgUser?.id || "-"}</div>
          <div>Имя: {tgUser?.first_name || "-"}</div>
          <div>Фамилия: {tgUser?.last_name || "-"}</div>
          <div>Username: {tgUser?.username ? `@${tgUser.username}` : "-"}</div>
          {!tgUser?.id && (
            <div style={{ color: "#b91c1c", fontSize: 12, marginTop: 8 }}>
              ID не получен: открывайте магазин через кнопку в боте (/start →
              Открыть каталог), а не как обычную ссылку.
            </div>
          )}
        </div>
      </div>
    </section>
  );

  return (
    <main style={shellStyle}>
      <header
        style={{
          ...glassStyle,
          padding: "14px 16px",
          marginBottom: 18,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          boxShadow: "0 10px 28px rgba(0,0,0,0.22)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {!logoFailed ? (
            <img
              src="/logo.jpg"
              alt="TechPoint"
              onError={() => setLogoFailed(true)}
              style={{
                width: 42,
                height: 42,
                borderRadius: 12,
                objectFit: "cover",
                border: "1px solid rgba(255,255,255,0.16)",
              }}
            />
          ) : (
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 12,
                background: "#ffffff",
                color: "#111827",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 900,
                fontSize: 16,
              }}
            >
              TP
            </div>
          )}

          <div>
            <div
              style={{
                fontSize: 22,
                fontWeight: 900,
                letterSpacing: "-0.03em",
                lineHeight: 1.1,
              }}
            >
              TechPoint
            </div>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>
              Магазин электроники
            </div>
          </div>
        </div>

        <button
          onClick={() => {
            setActiveTab("profile");
            loadMyOrders(tgUser?.id);
          }}
          style={{
            padding: "9px 12px",
            borderRadius: 12,
            border: "none",
            background: "rgba(255,255,255,0.12)",
            color: "#ffffff",
            fontSize: 12,
            fontWeight: 800,
            whiteSpace: "nowrap",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            cursor: "pointer",
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 8l-9-5-9 5v8l9 5 9-5V8z" />
            <path d="M3.3 7L12 12l8.7-5" />
            <path d="M12 22V12" />
          </svg>
          <span>
            Заказы{myOrders.length > 0 ? ` (${myOrders.length})` : ""}
          </span>
        </button>
      </header>

      {toast && (
        <div
          style={{
            background: toast.type === "ok" ? "#dcfce7" : "#fee2e2",
            color: toast.type === "ok" ? "#166534" : "#991b1b",
            padding: 14,
            borderRadius: 16,
            marginBottom: 16,
            fontWeight: 800,
          }}
        >
          {toast.text}
        </div>
      )}

      {activeTab === "home" && renderHome()}
      {activeTab === "catalog" && renderCatalog()}
      {activeTab === "cart" && renderCart()}
      {activeTab === "profile" && renderProfile()}

      {selectedProduct && (
        <div
          onClick={() => setSelectedProduct(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.72)",
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "center",
            padding: 12,
            zIndex: 50,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 480,
              background: "#ffffff",
              color: "#111827",
              borderRadius: 24,
              padding: 18,
              maxHeight: "86vh",
              overflowY: "auto",
            }}
          >
            {selectedProduct.image && (
              <img
                src={selectedProduct.image}
                alt={selectedProduct.title}
                style={{
                  width: "100%",
                  height: 220,
                  objectFit: "cover",
                  borderRadius: 16,
                  marginBottom: 12,
                }}
              />
            )}

            <div style={statusStyle(selectedProduct.status)}>
              {selectedProduct.status}
            </div>

            <div style={{ fontSize: 20, fontWeight: 900, marginBottom: 8 }}>
              {selectedProduct.title}
            </div>

            <div
              style={{
                fontSize: 14,
                color: "#4b5563",
                lineHeight: 1.5,
                marginBottom: 14,
              }}
            >
              {selectedProduct.description || "Описание скоро появится."}
            </div>

            <div style={{ fontSize: 22, fontWeight: 900, marginBottom: 14 }}>
              {formatPrice(selectedProduct.price)}
            </div>

            <div style={{ display: "grid", gap: 8 }}>
              <button
                onClick={() => {
                  addToCart(selectedProduct);
                  setSelectedProduct(null);
                }}
                style={{
                  width: "100%",
                  padding: 14,
                  border: "none",
                  borderRadius: 14,
                  background: "#111827",
                  color: "#fff",
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                Добавить в корзину
              </button>

              <button
                onClick={() => buyNow(selectedProduct)}
                style={{
                  width: "100%",
                  padding: 14,
                  border: "1px solid #d1d5db",
                  borderRadius: 14,
                  background: "#fff",
                  color: "#111827",
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                Купить сейчас
              </button>

              <button
                onClick={() => setSelectedProduct(null)}
                style={{
                  width: "100%",
                  padding: 12,
                  border: "none",
                  borderRadius: 14,
                  background: "#f3f4f6",
                  color: "#374151",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}

      <nav
        style={{
          position: "fixed",
          left: 12,
          right: 12,
          bottom: 12,
          background: "rgba(17,17,17,0.96)",
          border: "1px solid rgba(255,255,255,0.08)",
          borderRadius: 20,
          padding: 10,
          display: "grid",
          gridTemplateColumns: "repeat(4, 1fr)",
          gap: 8,
          backdropFilter: "blur(12px)",
          boxShadow: "0 12px 32px rgba(0,0,0,0.32)",
        }}
      >
        {(
          [
            { key: "home", label: "Главная" },
            { key: "catalog", label: "Каталог" },
            { key: "cart", label: "Корзина" },
            { key: "profile", label: "Заказы" },
          ] as Array<{ key: Tab; label: string }>
        ).map((item) => {
          const isActive = activeTab === item.key;

          return (
            <button
              key={item.key}
              onClick={() => {
                setActiveTab(item.key);
                if (item.key === "profile") {
                  loadMyOrders(tgUser?.id);
                }
              }}
              style={{
                border: "none",
                borderRadius: 14,
                padding: "9px 6px",
                background: isActive ? "#ffffff" : "transparent",
                color: isActive ? "#111827" : "#d4d4d8",
                fontWeight: 800,
                cursor: "pointer",
                fontSize: 12,
                position: "relative",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 4,
              }}
            >
              <div>{renderNavIcon(item.key)}</div>
              <div>{item.label}</div>

              {item.key === "cart" && totalItems > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: 4,
                    right: 10,
                    minWidth: 18,
                    height: 18,
                    padding: "0 4px",
                    borderRadius: 999,
                    background: isActive ? "#111827" : "#ffffff",
                    color: isActive ? "#ffffff" : "#111827",
                    fontSize: 11,
                    fontWeight: 900,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {totalItems}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </main>
  );
}
