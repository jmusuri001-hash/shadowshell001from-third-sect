const TAX_RATE = 30;
const CURRENCY = "KES";
const CONFIG_KEY = "stone-hardware-supabase-config";
const { createClient } = window.supabase || {};

const state = {
    client: null,
    user: null,
    products: [],
    sales: [],
    cart: new Map(),
    authMode: "signin"
};

const elements = {
    notice: document.querySelector("#app-notice"),
    configDialog: document.querySelector("#config-dialog"),
    authDialog: document.querySelector("#auth-dialog"),
    productDialog: document.querySelector("#product-dialog"),
    receiptDialog: document.querySelector("#receipt-dialog"),
    connectionLabel: document.querySelector("#connection-label"),
    signoutButton: document.querySelector("#signout-button"),
    pageTitle: document.querySelector("#page-title"),
    productSearch: document.querySelector("#product-search"),
    inventorySearch: document.querySelector("#inventory-search")
};

const viewTitles = {
    dashboard: "Overview",
    sales: "New sale",
    products: "Products & stock",
    invoices: "Invoices"
};

function money(value) {
    return new Intl.NumberFormat("en-KE", {
        style: "currency",
        currency: CURRENCY,
        minimumFractionDigits: 2
    }).format(Number(value) || 0);
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function showNotice(message, kind = "info") {
    elements.notice.textContent = message;
    elements.notice.className = `notice${kind === "error" ? " is-error" : kind === "success" ? " is-success" : ""}`;
    elements.notice.hidden = false;
}

function clearNotice() {
    elements.notice.hidden = true;
    elements.notice.textContent = "";
    elements.notice.className = "notice";
}

function showModalError(dialogId, message) {
    const errorElement = document.querySelector(`#${dialogId} .modal-error`);
    errorElement.textContent = message;
    errorElement.hidden = false;
}

function clearModalError(dialogId) {
    const errorElement = document.querySelector(`#${dialogId} .modal-error`);
    errorElement.textContent = "";
    errorElement.hidden = true;
}

function friendlyError(error) {
    if (!error) return "Something went wrong. Please try again.";
    const message = error.message || "Something went wrong. Please try again.";
    if (/Invalid login credentials/i.test(message)) return "Email or password is incorrect.";
    if (/Failed to fetch|NetworkError/i.test(message)) return "Could not reach Supabase. Check your connection and project URL.";
    if (/schema cache|create_sale/i.test(message)) return "Database setup is incomplete. Run supabase-schema.sql in your Supabase SQL editor.";
    return message;
}

function setConnected(connected) {
    document.querySelector(".status-dot").classList.toggle("is-connected", connected);
    elements.connectionLabel.textContent = connected ? "Cloud connected" : "Not connected";
    elements.signoutButton.hidden = !connected;
}

function navigate(view) {
    if (!viewTitles[view]) return;
    document.querySelectorAll(".view").forEach((section) => {
        const active = section.id === `view-${view}`;
        section.hidden = !active;
        section.classList.toggle("is-visible", active);
    });
    document.querySelectorAll(".nav-link[data-view-link]").forEach((button) => {
        button.classList.toggle("is-active", button.dataset.viewLink === view);
    });
    elements.pageTitle.textContent = viewTitles[view];
    clearNotice();
}

function updateCart() {
    const container = document.querySelector("#cart-lines");
    const entries = [...state.cart.entries()]
        .map(([productId, quantity]) => ({
            product: state.products.find((item) => item.id === productId),
            quantity
        }))
        .filter((entry) => entry.product);

    if (entries.length === 0) {
        container.innerHTML = '<p class="empty-state">Your cart is empty.</p>';
    } else {
        container.innerHTML = entries.map(({ product, quantity }) => `
            <div class="cart-line">
                <span class="cart-line-name">${escapeHtml(product.name)}</span>
                <strong class="cart-line-total">${money(product.price * quantity)}</strong>
                <div class="quantity-control">
                    <button type="button" data-cart-action="decrease" data-product-id="${product.id}" aria-label="Remove one ${escapeHtml(product.name)}">−</button>
                    <span>${quantity} × ${money(product.price)}</span>
                    <button type="button" data-cart-action="increase" data-product-id="${product.id}" aria-label="Add one ${escapeHtml(product.name)}" ${quantity >= product.stock ? "disabled" : ""}>+</button>
                </div>
                <span></span>
            </div>
        `).join("");
    }

    const subtotalCents = entries.reduce((sum, item) => (
        sum + Math.round(item.product.price * 100) * item.quantity
    ), 0);
    const taxCents = Math.round(subtotalCents * TAX_RATE / 100);
    const subtotal = subtotalCents / 100;
    const tax = taxCents / 100;
    document.querySelector("#cart-subtotal").textContent = money(subtotal);
    document.querySelector("#cart-tax").textContent = money(tax);
    document.querySelector("#cart-total").textContent = money(subtotal + tax);
    document.querySelector("#complete-sale").disabled = entries.length === 0;
}

function renderSaleProducts() {
    const search = elements.productSearch.value.trim().toLowerCase();
    const products = state.products.filter((product) => product.name.toLowerCase().includes(search)
        || String(product.sku || "").toLowerCase().includes(search));
    const container = document.querySelector("#sale-product-list");

    if (products.length === 0) {
        container.innerHTML = `<p class="empty-state">${state.products.length ? "No products match that search." : "No products yet. Add your stock in Products & stock."}</p>`;
        return;
    }

    container.innerHTML = products.map((product) => `
        <button class="product-tile" type="button" data-add-product="${product.id}" ${product.stock <= 0 ? "disabled" : ""}>
            <strong title="${escapeHtml(product.name)}">${escapeHtml(product.name)}</strong>
            <span class="tile-price">${money(product.price)}</span>
            <span>${product.stock} in stock${product.stock <= 0 ? " · Out of stock" : ""}</span>
        </button>
    `).join("");
}

function renderInventory() {
    const search = elements.inventorySearch.value.trim().toLowerCase();
    const products = state.products.filter((product) => product.name.toLowerCase().includes(search)
        || String(product.sku || "").toLowerCase().includes(search));
    const body = document.querySelector("#inventory-body");

    if (products.length === 0) {
        body.innerHTML = `<tr><td class="empty-state" colspan="7">${state.products.length ? "No products match that search." : "Your inventory is empty. Add your first product."}</td></tr>`;
        return;
    }

    body.innerHTML = products.map((product) => {
        const status = product.stock === 0 ? ["Out of stock", "out-stock"]
            : product.stock <= product.reorder_level ? ["Low stock", "low-stock"] : ["In stock", "in-stock"];
        return `<tr>
            <td>${escapeHtml(product.name)}</td>
            <td>${escapeHtml(product.sku || "—")}</td>
            <td>${money(product.price)}</td>
            <td>${product.stock}</td>
            <td>${product.reorder_level}</td>
            <td><span class="status-pill ${status[1]}">${status[0]}</span></td>
            <td><span class="adjust-control"><input type="number" min="0" step="1" value="${product.stock}" aria-label="New stock for ${escapeHtml(product.name)}" data-stock-input="${product.id}"><button type="button" data-save-stock="${product.id}">Save</button></span></td>
        </tr>`;
    }).join("");
}

function renderDashboard() {
    const today = new Date();
    const todayString = today.toLocaleDateString("en-CA");
    const todaySales = state.sales.filter((sale) => new Date(sale.created_at).toLocaleDateString("en-CA") === todayString);
    const todayTotal = todaySales.reduce((sum, sale) => sum + Number(sale.total), 0);
    const unitCount = state.products.reduce((sum, product) => sum + product.stock, 0);
    const lowStock = state.products.filter((product) => product.stock <= product.reorder_level);

    document.querySelector("#stat-today").textContent = money(todayTotal);
    document.querySelector("#stat-today-count").textContent = `${todaySales.length} invoice${todaySales.length === 1 ? "" : "s"}`;
    document.querySelector("#stat-products").textContent = String(state.products.length);
    document.querySelector("#stat-units").textContent = `${unitCount} total units`;
    document.querySelector("#stat-low").textContent = String(lowStock.length);
    document.querySelector("#recent-sales-body").innerHTML = state.sales.length
        ? state.sales.slice(0, 5).map((sale) => `<tr>
            <td>${escapeHtml(sale.invoice_number)}</td>
            <td>${escapeHtml(sale.customer_name || "Walk-in customer")}</td>
            <td>${new Date(sale.created_at).toLocaleDateString()}</td>
            <td class="align-right">${money(sale.total)}</td>
        </tr>`).join("")
        : '<tr><td class="empty-state" colspan="4">No sales recorded yet.</td></tr>';
    document.querySelector("#low-stock-list").innerHTML = lowStock.length
        ? lowStock.slice(0, 6).map((product) => `<div class="low-stock-item"><span class="low-stock-name">${escapeHtml(product.name)}</span><span class="stock-badge">${product.stock} left</span></div>`).join("")
        : '<p class="empty-state">No low-stock items. You are all set.</p>';
}

function renderInvoices() {
    const body = document.querySelector("#invoices-body");
    body.innerHTML = state.sales.length
        ? state.sales.map((sale) => `<tr>
            <td>${escapeHtml(sale.invoice_number)}</td>
            <td>${escapeHtml(sale.customer_name || "Walk-in customer")}</td>
            <td>${new Date(sale.created_at).toLocaleString()}</td>
            <td>${sale.sale_items?.length ?? 0}</td>
            <td class="align-right">${money(sale.total)}</td>
            <td><button class="invoice-link" type="button" data-open-receipt="${sale.id}">View / print</button></td>
        </tr>`).join("")
        : '<tr><td class="empty-state" colspan="6">No invoices yet. Completed sales will appear here.</td></tr>';
}

function renderAll() {
    renderDashboard();
    renderInventory();
    renderSaleProducts();
    renderInvoices();
    updateCart();
}

async function loadStoreData() {
    if (!state.client || !state.user) return;
    const [productsResult, salesResult] = await Promise.all([
        state.client.from("products").select("*").order("name"),
        state.client.from("sales").select("*, sale_items(*)").order("created_at", { ascending: false }).limit(200)
    ]);

    if (productsResult.error) throw productsResult.error;
    if (salesResult.error) throw salesResult.error;

    state.products = productsResult.data.map((product) => ({
        ...product,
        price: Number(product.price),
        stock: Number(product.stock),
        reorder_level: Number(product.reorder_level)
    }));
    state.sales = salesResult.data || [];
    renderAll();
}

function openReceipt(sale) {
    const saleItems = sale.sale_items || [];
    const date = new Date(sale.created_at);
    const rows = saleItems.map((item) => `<tr>
        <td>${escapeHtml(item.product_name)}</td>
        <td>${item.quantity}</td>
        <td>${money(item.unit_price)}</td>
        <td class="align-right">${money(item.line_total)}</td>
    </tr>`).join("");

    document.querySelector("#receipt-content").innerHTML = `
        <header class="receipt-header">
            <div><p class="eyebrow">STONE LTD HARDWARE</p><h2>Sales invoice</h2><span>${escapeHtml(sale.customer_name || "Walk-in customer")}</span></div>
            <div class="receipt-meta"><strong>${escapeHtml(sale.invoice_number)}</strong><br>${date.toLocaleString()}<br>Payment status: Paid</div>
        </header>
        <div class="table-wrap"><table class="receipt-table">
            <thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th class="align-right">Amount</th></tr></thead>
            <tbody>${rows}</tbody>
        </table></div>
        <div class="receipt-total">
            <div><span>Subtotal</span><strong>${money(sale.subtotal)}</strong></div>
            <div><span>Tax (${Number(sale.tax_rate).toFixed(0)}%)</span><strong>${money(sale.tax_amount)}</strong></div>
            <div class="receipt-grand"><span>Total paid</span><strong>${money(sale.total)}</strong></div>
        </div>
        <p class="receipt-thanks">Thank you for shopping with Stone Ltd Hardware.</p>
    `;
    elements.receiptDialog.showModal();
}

async function connectWithConfig(config) {
    if (typeof createClient !== "function") {
        showModalError("config-dialog", "Could not load the Supabase client. Check your internet connection and reload the app.");
        return;
    }

    state.client = createClient(config.url, config.key);
    const { data, error } = await state.client.auth.getSession();
    if (error) throw error;

    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    setConnected(Boolean(data.session));
    elements.configDialog.close();
    if (data.session) {
        state.user = data.session.user;
        await loadStoreData();
        return;
    }
    elements.authDialog.showModal();
}

async function completeSale() {
    const items = [...state.cart.entries()].map(([productId, quantity]) => ({ product_id: productId, quantity }));
    if (!items.length || !state.client) return;

    const button = document.querySelector("#complete-sale");
    button.disabled = true;
    button.textContent = "Saving invoice…";
    clearNotice();

    try {
        const { data, error } = await state.client.rpc("create_sale", {
            p_customer_name: document.querySelector("#customer-name").value.trim() || null,
            p_tax_rate: TAX_RATE,
            p_items: items
        });
        if (error) throw error;

        state.cart.clear();
        document.querySelector("#customer-name").value = "";
        await loadStoreData();
        navigate("invoices");

        const saleId = typeof data === "string" ? data : data?.id;
        const sale = state.sales.find((record) => record.id === saleId);
        if (sale) openReceipt(sale);
        showNotice("Sale completed and inventory updated.", "success");
    } catch (error) {
        showNotice(friendlyError(error), "error");
    } finally {
        button.textContent = "Complete sale";
        updateCart();
    }
}

async function saveProduct(event) {
    event.preventDefault();
    clearModalError("product-dialog");
    if (!state.client || !state.user) return;

    const form = event.currentTarget;
    const values = new FormData(form);
    const product = {
        owner_id: state.user.id,
        name: String(values.get("name")).trim(),
        sku: String(values.get("sku")).trim() || null,
        price: Number(values.get("price")),
        stock: Number(values.get("stock")),
        reorder_level: Number(values.get("reorder"))
    };

    try {
        const { error } = await state.client.from("products").insert(product);
        if (error) throw error;
        form.reset();
        document.querySelector("#product-reorder").value = "5";
        elements.productDialog.close();
        await loadStoreData();
        showNotice("Product added to inventory.", "success");
    } catch (error) {
        showModalError("product-dialog", friendlyError(error));
    }
}

async function saveStock(productId, input) {
    const newStock = Number(input.value);
    if (!Number.isInteger(newStock) || newStock < 0) {
        showNotice("Stock must be a whole number greater than or equal to zero.", "error");
        return;
    }

    try {
        const { error } = await state.client.from("products").update({ stock: newStock }).eq("id", productId);
        if (error) throw error;
        await loadStoreData();
        showNotice("Stock quantity updated.", "success");
    } catch (error) {
        showModalError("auth-dialog", friendlyError(error));
    }
}

async function handleAuthSubmit(event) {
    event.preventDefault();
    clearModalError("auth-dialog");
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email")).trim();
    const password = String(formData.get("password"));
    const button = document.querySelector("#auth-submit");
    button.disabled = true;

    try {
        const response = state.authMode === "signup"
            ? await state.client.auth.signUp({ email, password })
            : await state.client.auth.signInWithPassword({ email, password });
        if (response.error) throw response.error;
        if (state.authMode === "signup" && !response.data.session) {
            elements.authDialog.close();
            showNotice("Account created. Check your email to confirm it, then sign in.", "success");
            return;
        }
        state.user = response.data.user;
        elements.authDialog.close();
        setConnected(true);
        await loadStoreData();
        showNotice("Store connected. You are ready to trade.", "success");
    } catch (error) {
        showNotice(friendlyError(error), "error");
    } finally {
        button.disabled = false;
    }
}

function setupEvents() {
    document.querySelectorAll("[data-view-link]").forEach((button) => {
        button.addEventListener("click", () => navigate(button.dataset.viewLink));
    });

    document.querySelector("#settings-button").addEventListener("click", () => elements.configDialog.showModal());
    document.querySelector("#add-product-button").addEventListener("click", () => elements.productDialog.showModal());
    document.querySelector("#product-form").addEventListener("submit", saveProduct);
    document.querySelector("#complete-sale").addEventListener("click", completeSale);
    document.querySelector("#clear-cart").addEventListener("click", () => {
        state.cart.clear();
        updateCart();
    });
    document.querySelector("#product-search").addEventListener("input", renderSaleProducts);
    document.querySelector("#inventory-search").addEventListener("input", renderInventory);
    document.querySelector("#auth-form").addEventListener("submit", handleAuthSubmit);
    document.querySelector("#print-receipt").addEventListener("click", () => window.print());
    document.querySelector("#auth-switch").addEventListener("click", () => {
        clearModalError("auth-dialog");
        state.authMode = state.authMode === "signin" ? "signup" : "signin";
        document.querySelector("#auth-heading").textContent = state.authMode === "signup" ? "Create your account" : "Sign in";
        document.querySelector("#auth-submit").textContent = state.authMode === "signup" ? "Create account" : "Sign in";
        document.querySelector("#auth-switch").textContent = state.authMode === "signup" ? "Already have an account? Sign in" : "Create a store account";
    });
    document.querySelector("#config-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        clearModalError("config-dialog");
        const formData = new FormData(event.currentTarget);
        const config = { url: String(formData.get("url")).trim().replace(/\/+$/, ""), key: String(formData.get("key")).trim() };
        try {
            await connectWithConfig(config);
        } catch (error) {
            showModalError("config-dialog", friendlyError(error));
        }
    });

    document.querySelector("#sale-product-list").addEventListener("click", (event) => {
        const button = event.target.closest("[data-add-product]");
        if (!button) return;
        const product = state.products.find((item) => item.id === button.dataset.addProduct);
        if (!product || product.stock < 1) return;
        const quantity = state.cart.get(product.id) || 0;
        if (quantity >= product.stock) {
            showNotice(`Only ${product.stock} ${product.name} available in stock.`, "error");
            return;
        }
        state.cart.set(product.id, quantity + 1);
        updateCart();
        clearNotice();
    });

    document.querySelector("#cart-lines").addEventListener("click", (event) => {
        const button = event.target.closest("[data-cart-action]");
        if (!button) return;
        const product = state.products.find((item) => item.id === button.dataset.productId);
        if (!product) return;
        const quantity = state.cart.get(product.id) || 0;
        const nextQuantity = button.dataset.cartAction === "increase" ? quantity + 1 : quantity - 1;
        if (nextQuantity <= 0) state.cart.delete(product.id);
        else if (nextQuantity <= product.stock) state.cart.set(product.id, nextQuantity);
        updateCart();
    });

    document.querySelector("#inventory-body").addEventListener("click", async (event) => {
        const button = event.target.closest("[data-save-stock]");
        if (!button) return;
        const productId = button.dataset.saveStock;
        const input = document.querySelector(`[data-stock-input="${CSS.escape(productId)}"]`);
        await saveStock(productId, input);
    });

    document.querySelector("#invoices-body").addEventListener("click", (event) => {
        const button = event.target.closest("[data-open-receipt]");
        if (!button) return;
        const sale = state.sales.find((record) => record.id === button.dataset.openReceipt);
        if (sale) openReceipt(sale);
    });

    document.querySelectorAll("[data-close-dialog]").forEach((button) => {
        button.addEventListener("click", () => document.getElementById(button.dataset.closeDialog).close());
    });

    document.querySelectorAll("dialog").forEach((dialog) => {
        dialog.addEventListener("click", (event) => {
            if (event.target === dialog) dialog.close();
        });
        dialog.addEventListener("close", () => {
            const errorElement = dialog.querySelector(".modal-error");
            if (errorElement) {
                errorElement.textContent = "";
                errorElement.hidden = true;
            }
        });
    });

    elements.signoutButton.addEventListener("click", async () => {
        if (!state.client) return;
        const { error } = await state.client.auth.signOut();
        if (error) {
            showNotice(friendlyError(error), "error");
            return;
        }
        state.user = null;
        state.products = [];
        state.sales = [];
        state.cart.clear();
        setConnected(false);
        renderAll();
        elements.authDialog.showModal();
    });
}

function boot() {
    document.querySelector("#today-label").textContent = new Intl.DateTimeFormat("en-KE", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric"
    }).format(new Date());
    setupEvents();
    const savedConfig = localStorage.getItem(CONFIG_KEY);
    if (!savedConfig) {
        elements.configDialog.showModal();
        return;
    }
    try {
        connectWithConfig(JSON.parse(savedConfig)).catch((error) => {
            showNotice(friendlyError(error), "error");
            elements.configDialog.showModal();
        });
    } catch (error) {
        localStorage.removeItem(CONFIG_KEY);
        showNotice(friendlyError(error), "error");
        elements.configDialog.showModal();
    }
}

boot();
