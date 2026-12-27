/* ==========================================================================
   Dhaba Express — frontend (vanilla JS, no build step)
   Talks to the FastAPI backend in dhaba/web.py through /api/*.
   ========================================================================== */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const CART_KEY = 'dhaba_cart_v1';
  const MAX_QTY = 20;

  const STATUS = {
    placed: { label: 'Placed', hint: 'Kitchen ka intezaar' },
    paid: { label: 'Paid', hint: 'Payment ho gayi' },
    cooked: { label: 'Cooked', hint: 'Stove se utar gaya' },
    delivered: { label: 'Delivered', hint: 'Rider ne pahuncha diya' },
    failed: { label: 'Payment failed', hint: 'Payment nahi ho payi' },
  };

  // Pretty extras for known dishes; unknown dishes still work with a fallback.
  const DISH_INFO = {
    chai: { emoji: '☕️', tag: 'Chai', desc: 'Doodh wali kadak chai, adrak ke saath — din ki shuruaat.' },
    naan: { emoji: '🍞', tag: 'Bread', desc: 'Tandoor se garam garam naan, makkhan laga ke.' },
    karahi: { emoji: '🍲', tag: 'Main', desc: 'Dhaba ki signature karahi, fresh masalay ke saath.' },
    biryani: { emoji: '🍛', tag: 'Main', desc: 'Khushbu wali biryani, raita aur salad ke saath.' },
  };

  const state = {
    user: null,
    dishes: [],
    cart: loadCart(),
    orders: [],
    deliveryMinutes: null,
    cooking: false,
    lastCook: null,
    report: null,
    placing: false,
    authMode: 'login',
    pendingAction: null,
    view: 'menu',
  };

  /* ------------------------------------------------------------ helpers --- */

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function cap(text) {
    const s = String(text ?? '');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function rs(amount) {
    return 'Rs ' + Number(amount || 0).toLocaleString('en-PK');
  }

  function dishInfo(name) {
    return DISH_INFO[name] || { emoji: '🍽️', tag: 'Dish', desc: 'Dhaba ki taaza dish.' };
  }

  function statusInfo(status) {
    return STATUS[status] || { label: cap(status), hint: '' };
  }

  async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch(path, {
        method,
        credentials: 'same-origin',
        headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (_networkError) {
      const err = new Error('Server se connect nahi ho raha — kya `uv run web.py` chal raha hai?');
      err.status = 0;
      throw err;
    }
    let data = null;
    try {
      data = await res.json();
    } catch (_notJson) {
      data = null;
    }
    if (!res.ok) {
      let message = 'Kuch ghalat ho gaya, dobara koshish karein';
      const detail = data && data.detail;
      if (typeof detail === 'string') message = detail;
      else if (Array.isArray(detail)) {
        message = detail.map((d) => (d && d.msg ? d.msg : '')).filter(Boolean).join(', ') || message;
      }
      const err = new Error(message);
      err.status = res.status;
      throw err;
    }
    return data || {};
  }

  function toast(message, type = 'info') {
    const box = $('#toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const icon = type === 'success' ? '✅' : type === 'error' ? '⚠️' : 'ℹ️';
    el.innerHTML = `<span class="toast-ico" aria-hidden="true">${icon}</span><span>${esc(message)}</span>`;
    box.appendChild(el);
    setTimeout(() => {
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 300);
    }, 3600);
  }

  /* ---------------------------------------------------------------- cart --- */

  function loadCart() {
    try {
      const raw = JSON.parse(localStorage.getItem(CART_KEY) || '{}');
      const clean = {};
      if (raw && typeof raw === 'object') {
        for (const [name, qty] of Object.entries(raw)) {
          const n = Number(qty);
          if (typeof name === 'string' && name && Number.isFinite(n) && n >= 1) {
            clean[name] = Math.min(MAX_QTY, Math.floor(n));
          }
        }
      }
      return clean;
    } catch (_broken) {
      return {};
    }
  }

  function saveCart() {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(state.cart));
    } catch (_storageFull) {
      /* private mode — cart simply will not survive a refresh */
    }
  }

  function cartEntries() {
    return Object.entries(state.cart).filter(([, qty]) => qty > 0);
  }

  function cartTotal() {
    let total = 0;
    for (const [name, qty] of cartEntries()) {
      const dish = state.dishes.find((d) => d.name === name);
      if (dish) total += dish.price * qty;
    }
    return total;
  }

  function renderCart(pulse = false) {
    const bar = $('#cart-bar');
    if (!bar) return;
    const entries = cartEntries();
    document.body.classList.toggle('has-cart', entries.length > 0);
    if (!entries.length) {
      bar.classList.add('hidden');
      bar.classList.remove('appear');
      bar.innerHTML = '';
      return;
    }
    const wasHidden = bar.classList.contains('hidden');
    bar.classList.remove('hidden');

    const chips = entries.map(([name, qty]) => `
      <span class="cart-chip">
        <b>${esc(cap(name))}</b>&nbsp;× ${qty}
        <button type="button" data-cart-remove="${esc(name)}" aria-label="${esc(cap(name))} cart se hatao">×</button>
      </span>`).join('');

    bar.innerHTML = `
      <div class="cart-inner">
        <div class="cart-items">
          <span class="cart-label">🛒 Aapka cart</span>
          <div class="cart-chips">${chips}</div>
        </div>
        <div class="cart-total">
          <small>Total</small>
          <strong>${rs(cartTotal())}</strong>
        </div>
        <div class="cart-actions">
          <button class="btn btn-clear" id="cart-clear" type="button" ${state.placing ? 'disabled' : ''}>Clear</button>
          <button class="btn btn-primary" id="cart-place" type="button" ${state.placing ? 'disabled' : ''}>
            ${state.placing ? '<span class="spinner"></span> Order ho raha hai…' : 'Place order →'}
          </button>
        </div>
      </div>`;

    if (wasHidden) bar.classList.add('appear');
    if (pulse) {
      const inner = $('.cart-inner', bar);
      if (inner) {
        inner.classList.remove('pulse');
        void inner.offsetWidth;
        inner.classList.add('pulse');
      }
    }
  }

  function addToCart(dish, qty) {
    const have = state.cart[dish] || 0;
    if (have >= MAX_QTY) {
      toast(`Ek dish max ${MAX_QTY} tak order ho sakti hai`, 'error');
      return;
    }
    const next = Math.min(MAX_QTY, have + qty);
    state.cart[dish] = next;
    saveCart();
    renderCart(true);
    toast(`${next - have} × ${cap(dish)} cart mein add ho gaya`, 'success');
  }

  /* ---------------------------------------------------------------- menu --- */

  async function loadMenu() {
    try {
      const data = await api('/api/menu');
      state.dishes = data.dishes || [];
      renderDishes();
      renderCart();
    } catch (err) {
      state.dishes = [];
      const grid = $('#dish-grid');
      grid.innerHTML = `
        <div class="empty-card">
          <span class="empty-emoji" aria-hidden="true">🍽️</span>
          <h3>Menu load nahi hua</h3>
          <p>${esc(err.message)}</p>
          <button class="btn btn-primary" type="button" data-retry="menu">Try again</button>
        </div>`;
      renderCart();
    }
  }

  function renderDishes() {
    const grid = $('#dish-grid');
    if (!grid) return;
    if (!state.dishes.length) {
      grid.innerHTML = '<div class="empty-card"><p>Menu abhi khali hai.</p></div>';
      return;
    }
    grid.innerHTML = state.dishes.map((dish, i) => {
      const info = dishInfo(dish.name);
      return `
        <article class="dish-card" data-dish="${esc(dish.name)}" style="--i:${i}">
          <div class="dish-top">
            <span class="dish-emoji" aria-hidden="true">${info.emoji}</span>
            <span class="dish-tag">${esc(info.tag)}</span>
          </div>
          <h3 class="dish-name">${esc(cap(dish.name))}</h3>
          <p class="dish-desc">${esc(info.desc)}</p>
          <div class="dish-meta">
            <span class="dish-price">${rs(dish.price)}</span>
            <span class="dish-time">🔥 ${esc(dish.cook_seconds)}s on stove</span>
          </div>
          <div class="dish-actions">
            <div class="stepper" data-qty="1">
              <button class="step-btn" type="button" data-step="-1" aria-label="Quantity kam karein">−</button>
              <span class="step-val" aria-live="polite">1</span>
              <button class="step-btn" type="button" data-step="1" aria-label="Quantity zyada karein">+</button>
            </div>
            <button class="btn btn-primary btn-sm add-btn" type="button">Add to cart</button>
          </div>
        </article>`;
    }).join('');
  }

  /* ------------------------------------------------------------ delivery --- */

  async function loadDelivery() {
    const chip = $('#weather-chip');
    try {
      const data = await api('/api/delivery');
      state.deliveryMinutes = data.minutes;
      renderDelivery();
    } catch (_err) {
      if (chip) {
        chip.textContent = '🌦️ Weather update nahi mila — 30 min ka andaza';
        chip.classList.remove('rain');
      }
    }
  }

  function renderDelivery() {
    const minutes = state.deliveryMinutes;
    if (minutes == null) return;
    const raining = minutes >= 50;
    const valueEl = $('#delivery-minutes');
    const noteEl = $('#delivery-note');
    const chip = $('#weather-chip');
    if (valueEl) valueEl.textContent = `${minutes} min`;
    if (noteEl) {
      noteEl.textContent = raining
        ? 'Live weather: barish ho rahi hai, isliye rider thoda late aayega.'
        : 'Live weather: aaj clear mausam hai, rider time par aayega.';
    }
    if (chip) {
      chip.textContent = raining ? '🌧️ Barish — delivery 50 min' : '🌤️ Aaj delivery 30 min mein';
      chip.classList.toggle('rain', raining);
    }
  }

  /* ---------------------------------------------------------------- auth --- */

  function showAuthError(message) {
    const el = $('#auth-error');
    el.textContent = message;
    el.classList.remove('hidden');
  }

  function hideAuthError() {
    const el = $('#auth-error');
    el.textContent = '';
    el.classList.add('hidden');
  }

  function setAuthMode(mode) {
    state.authMode = mode === 'register' ? 'register' : 'login';
    const reg = state.authMode === 'register';
    $$('.auth-tab').forEach((tab) => {
      const on = tab.dataset.mode === state.authMode;
      tab.classList.toggle('active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('#auth-title').textContent = reg ? 'Naya account banayein' : 'Welcome back';
    $('#auth-sub').textContent = reg
      ? 'Username chunein aur kam se kam 8 characters ka password.'
      : 'Login karein aur order shuru karein.';
    $('#auth-submit').textContent = reg ? 'Register' : 'Login';
    const password = $('#auth-password');
    password.setAttribute('autocomplete', reg ? 'new-password' : 'current-password');
    password.placeholder = reg ? 'At least 8 characters' : 'Your password';
    hideAuthError();
  }

  function openAuth(mode = 'login', pending = null) {
    state.pendingAction = pending || null;
    setAuthMode(mode);
    $('#auth-form').reset();
    $('#auth-modal').classList.remove('hidden');
    document.body.classList.add('modal-open');
    setTimeout(() => {
      const username = $('#auth-username');
      if (username) username.focus();
    }, 40);
  }

  function closeAuth() {
    $('#auth-modal').classList.add('hidden');
    document.body.classList.remove('modal-open');
    state.pendingAction = null;
    hideAuthError();
  }

  async function submitAuth(event) {
    event.preventDefault();
    if ($('#auth-submit').disabled) return;

    const username = $('#auth-username').value.trim();
    const password = $('#auth-password').value;
    const mode = state.authMode;
    hideAuthError();

    if (!username) {
      showAuthError('Username likhna zaroori hai.');
      return;
    }
    if (mode === 'register' && password.length < 8) {
      showAuthError('Password kam se kam 8 characters ka hona chahiye.');
      return;
    }
    if (!password) {
      showAuthError('Password likhein.');
      return;
    }

    const button = $('#auth-submit');
    const label = button.textContent;
    button.disabled = true;
    button.innerHTML = `<span class="spinner"></span> ${mode === 'register' ? 'Account ban raha hai…' : 'Login ho raha hai…'}`;

    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const data = await api(endpoint, { method: 'POST', body: { username, password } });
      state.user = data.user;
      const pending = state.pendingAction;
      closeAuth();
      $('#auth-form').reset();
      renderAccount();
      toast(
        mode === 'register'
          ? `Welcome, ${data.user.username}! Account ban gaya 🎉`
          : `Welcome back, ${data.user.username}! 👋`,
        'success'
      );
      await loadOrders();
      if (pending === 'place-order') {
        await placeOrder();
      } else if (pending) {
        switchView(pending);
      } else if (state.view !== 'menu') {
        switchView(state.view);
      }
    } catch (err) {
      showAuthError(err.message || 'Kuch ghalat ho gaya');
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  }

  function renderAccount() {
    const area = $('#account-area');
    if (!area) return;
    if (state.user) {
      const initial = String(state.user.username || '?').charAt(0).toUpperCase();
      area.innerHTML = `
        <span class="user-chip" title="Logged in">
          <span class="avatar" aria-hidden="true">${esc(initial)}</span>
          <span class="user-name">${esc(state.user.username)}</span>
        </span>
        <button class="btn btn-soft btn-sm" id="logout-btn" type="button">Logout</button>`;
    } else {
      area.innerHTML = `
        <button class="btn btn-soft btn-sm" type="button" data-auth-open="login">Login</button>
        <button class="btn btn-primary btn-sm" type="button" data-auth-open="register">Register</button>`;
    }
  }

  async function logout() {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch (_network) {
      /* even if the server is gone, clear the local view */
    }
    state.user = null;
    state.orders = [];
    state.lastCook = null;
    state.report = null;
    renderAccount();
    renderCart();
    toast('Logout ho gaya. Phir milte hain! 👋', 'info');
    if (state.view !== 'menu') {
      switchView(state.view);
    } else {
      renderOrders();
    }
  }

  function handleSessionLost() {
    if (!state.user) return;
    state.user = null;
    state.orders = [];
    state.lastCook = null;
    state.report = null;
    renderAccount();
    renderCart();
    toast('Session khatam ho gaya — dobara login karein.', 'error');
    if (state.view !== 'menu') switchView(state.view);
  }

  function guestPrompt(text, pending) {
    return `
      <div class="guest-card">
        <span class="guest-emoji" aria-hidden="true">🔐</span>
        <h3>Pehle login karein</h3>
        <p>${esc(text)}</p>
        <div class="guest-actions">
          <button class="btn btn-primary" type="button" data-auth-open="login" data-pending="${esc(pending)}">Login karein</button>
          <button class="btn btn-soft" type="button" data-auth-open="register" data-pending="${esc(pending)}">Naya account</button>
        </div>
      </div>`;
  }

  /* -------------------------------------------------------------- orders --- */

  async function loadOrders() {
    if (!state.user) {
      state.orders = [];
      renderOrders();
      return;
    }
    try {
      const data = await api('/api/orders');
      state.orders = data.orders || [];
      renderOrders();
    } catch (err) {
      if (err.status === 401) return handleSessionLost();
      toast(err.message || 'Orders load nahi hue', 'error');
    }
  }

  function orderCard(order) {
    const info = dishInfo(order.dish);
    const st = statusInfo(order.status);
    return `
      <article class="order-card status-${esc(order.status)}">
        <span class="order-emoji" aria-hidden="true">${info.emoji}</span>
        <div class="order-main">
          <div class="order-line">
            <h4>${esc(cap(order.dish))} <span class="order-qty">× ${esc(order.quantity)}</span></h4>
            <span class="badge badge-${esc(order.status)}">${esc(st.label)}</span>
          </div>
          <p class="order-sub">Order #${esc(order.id)} · ${esc(st.hint)}</p>
        </div>
        <div class="order-total">${rs(order.total)}</div>
      </article>`;
  }

  function renderOrders() {
    const summary = $('#orders-summary');
    const list = $('#order-list');
    if (!state.user) {
      summary.innerHTML = '';
      list.innerHTML = guestPrompt('Apne orders dekhne ke liye login karein.', 'orders');
      return;
    }
    const orders = state.orders;
    const counts = {};
    for (const order of orders) counts[order.status] = (counts[order.status] || 0) + 1;

    summary.innerHTML = `
      <span class="sum-pill"><small>Total</small><strong>${orders.length}</strong></span>` +
      Object.keys(STATUS)
        .filter((status) => counts[status])
        .map((status) => `
          <span class="sum-pill sum-${esc(status)}">
            <small>${esc(STATUS[status].label)}</small><strong>${counts[status]}</strong>
          </span>`)
        .join('');

    if (!orders.length) {
      list.innerHTML = `
        <div class="empty-card">
          <span class="empty-emoji" aria-hidden="true">🍽️</span>
          <h3>Abhi koi order nahi</h3>
          <p>Menu se apni pasand ki dish chunein aur order karein.</p>
          <button class="btn btn-primary" type="button" data-view="menu">Menu dekhein</button>
        </div>`;
      return;
    }
    list.innerHTML = orders.slice().reverse().map(orderCard).join('');
  }

  async function placeOrder() {
    if (state.placing) return;
    const entries = cartEntries();
    if (!entries.length) {
      toast('Cart khali hai — pehle koi dish add karein.', 'info');
      return;
    }
    if (!state.user) {
      openAuth('login', 'place-order');
      return;
    }

    state.placing = true;
    renderCart();

    const placed = [];
    const remaining = {};
    let firstError = null;

    for (const [dish, qty] of entries) {
      if (firstError && firstError.status === 401) {
        remaining[dish] = qty;
        continue;
      }
      try {
        const data = await api('/api/orders', { method: 'POST', body: { dish, quantity: qty } });
        placed.push(data.order);
      } catch (err) {
        remaining[dish] = qty;
        if (!firstError) firstError = err;
      }
    }

    state.cart = remaining;
    saveCart();
    state.placing = false;
    renderCart();

    if (firstError && firstError.status === 401) {
      handleSessionLost();
      openAuth('login', 'place-order');
      return;
    }
    if (placed.length) {
      toast(
        placed.length === 1
          ? `Order #${placed[0].id} place ho gaya! 🎉`
          : `${placed.length} orders place ho gaye! 🎉`,
        'success'
      );
      await loadOrders();
      switchView('orders');
    }
    if (firstError) {
      toast(firstError.message || 'Order place nahi ho saka', 'error');
    }
  }

  /* ------------------------------------------------------------- kitchen --- */

  function renderKitchen() {
    const grid = $('#kitchen-grid');
    const panel = $('#kitchen-panel');
    const cookBtn = $('#cook-btn');
    if (!grid || !panel || !cookBtn) return;

    cookBtn.disabled = !state.user || state.cooking;
    cookBtn.classList.toggle('is-cooking', state.cooking);
    cookBtn.innerHTML = state.cooking
      ? '<span class="spinner"></span> Kitchen chal rahi hai…'
      : '🔥 Cook placed orders';

    if (!state.user) {
      grid.innerHTML = guestPrompt('Kitchen live dekhne aur orders pakane ke liye login karein.', 'kitchen');
      panel.innerHTML = '';
      return;
    }

    const waiting = state.orders.filter((order) => order.status === 'placed');

    if (!waiting.length && !state.cooking) {
      grid.innerHTML = `
        <div class="empty-card">
          <span class="empty-emoji" aria-hidden="true">🍳</span>
          <h3>Stoves khali hain</h3>
          <p>Koi order kitchen ka intezaar nahi kar raha. Menu se order karein, phir yahan se pakayein.</p>
          <button class="btn btn-primary" type="button" data-view="menu">Menu dekhein</button>
        </div>`;
    } else {
      grid.innerHTML = waiting.map((order, i) => {
        const info = dishInfo(order.dish);
        const active = state.cooking && i < 2;
        const note = active
          ? 'Stove par hai…'
          : state.cooking
            ? 'Line mein hai…'
            : 'Stove ka intezaar';
        return `
          <article class="kitchen-card ${active ? 'is-active' : ''}">
            <span class="k-emoji" aria-hidden="true">${active ? '🔥' : info.emoji}</span>
            <div class="k-main">
              <h4>${esc(cap(order.dish))} <span>× ${esc(order.quantity)}</span></h4>
              <p>Order #${esc(order.id)} · ${note}</p>
              <div class="k-bar"><span></span></div>
            </div>
            <span class="badge badge-${active ? 'cooked' : 'placed'}">${active ? 'Cooking' : 'Placed'}</span>
          </article>`;
      }).join('');
    }

    if (state.cooking) {
      panel.innerHTML = `
        <div class="cook-live">
          <h3><span class="spinner" aria-hidden="true"></span> Kitchen kaam kar rahi hai…</h3>
          <ol class="steps">
            <li class="done">Payment company ko request</li>
            <li class="active">2 stoves par cooking</li>
            <li>Rider delivery</li>
          </ol>
          <p class="muted">Har order pehle payment karta hai, phir stove ka intezaar, phir cooking. Thoda intezaar karein…</p>
        </div>`;
      return;
    }

    if (state.lastCook) {
      panel.innerHTML = renderCookResult(state.lastCook);
      return;
    }
    panel.innerHTML = '<p class="muted center">Abhi tak kitchen nahi chali. “Cook placed orders” dabayein.</p>';
  }

  function renderCookResult(result) {
    const cooked = result.cooked || [];
    if (result.message && !cooked.length) {
      return `<div class="cook-result"><p class="muted">${esc(result.message)}</p></div>`;
    }
    const minutes = result.delivery_minutes;
    const raining = minutes >= 50;
    const banner = minutes
      ? `<div class="delivery-banner ${raining ? 'rain' : ''}">
           <span aria-hidden="true">${raining ? '🌧️' : '🛵'}</span>
           Aaj ki delivery: <strong>${esc(minutes)} min</strong>
           <span>· ${raining ? 'barish ki wajah se extra time' : 'mosam saaf hai'}</span>
         </div>`
      : '';
    const rows = cooked.map((order, i) => {
      const info = dishInfo(order.dish);
      const st = statusInfo(order.status);
      return `
        <div class="result-row" style="--i:${i}">
          <span class="r-emoji" aria-hidden="true">${order.status === 'failed' ? '⚠️' : info.emoji}</span>
          <div class="r-main">
            <strong>${esc(cap(order.dish))} × ${esc(order.quantity)} <span class="muted">· ${rs(order.total)}</span></strong>
            <small>Order #${esc(order.id)} · ${esc(st.hint)}</small>
          </div>
          <span class="badge badge-${esc(order.status)}">${esc(st.label)}</span>
        </div>`;
    }).join('');
    return `
      <div class="cook-result">
        <div class="cook-head">
          <h3>🍽️ Kitchen run complete</h3>
          <span class="muted">${cooked.length} order process hue</span>
        </div>
        ${banner}
        <div class="result-list">${rows}</div>
      </div>`;
  }

  async function cookOrders() {
    if (state.cooking) return;
    if (!state.user) {
      openAuth('login', 'kitchen');
      return;
    }
    state.cooking = true;
    renderKitchen();
    try {
      const data = await api('/api/cook', { method: 'POST' });
      state.cooking = false;
      state.lastCook = data;
      if (data.delivery_minutes) {
        state.deliveryMinutes = data.delivery_minutes;
        renderDelivery();
      }
      const cooked = data.cooked || [];
      const delivered = cooked.filter((order) => order.status === 'delivered').length;
      const failed = cooked.filter((order) => order.status === 'failed').length;
      if (data.message && !cooked.length) {
        toast(data.message, 'info');
      } else {
        toast(
          `Kitchen done: ${delivered} delivered${failed ? `, ${failed} failed` : ''}`,
          failed ? 'info' : 'success'
        );
      }
      await loadOrders();
      renderKitchen();
    } catch (err) {
      state.cooking = false;
      renderKitchen();
      if (err.status === 401) {
        handleSessionLost();
        openAuth('login', 'kitchen');
      } else {
        toast(err.message || 'Kitchen mein masla aa gaya', 'error');
      }
    }
  }

  /* -------------------------------------------------------------- report --- */

  async function loadReport() {
    const stats = $('#report-stats');
    const statusEl = $('#report-status');
    const note = $('#report-note');
    if (!stats || !statusEl || !note) return;

    if (!state.user) {
      stats.innerHTML = guestPrompt('Sales report dekhne ke liye login karein.', 'report');
      statusEl.innerHTML = '';
      note.innerHTML = '';
      return;
    }

    stats.innerHTML = Array.from({ length: 4 }, () => '<div class="stat-card skeleton" aria-hidden="true"></div>').join('');
    statusEl.innerHTML = '';
    note.innerHTML = '';
    try {
      const data = await api('/api/report');
      state.report = data.report;
      renderReport();
    } catch (err) {
      if (err.status === 401) return handleSessionLost();
      stats.innerHTML = `<div class="empty-card"><p>${esc(err.message || 'Report load nahi hui')}</p></div>`;
    }
  }

  function renderReport() {
    const report = state.report;
    if (!report) return;
    const stats = $('#report-stats');
    const statusEl = $('#report-status');
    const note = $('#report-note');
    const byStatus = report.by_status || {};
    const total = report.orders || 0;
    const delivered = byStatus.delivered || 0;

    const cards = [
      { label: 'Total orders', value: total, sub: 'sab statuses mila ke', cls: '' },
      { label: 'Revenue', value: rs(report.revenue), sub: 'sirf delivered orders se', cls: 'accent' },
      { label: 'Best seller', value: report.best_seller ? cap(report.best_seller) : '—', sub: 'delivered quantity ke hisaab se', cls: 'green' },
      { label: 'Delivered', value: delivered, sub: `total ${total} mein se`, cls: '' },
    ];
    stats.innerHTML = cards.map((card, i) => `
      <div class="stat-card ${card.cls}" style="--i:${i}">
        <small>${esc(card.label)}</small>
        <strong>${esc(card.value)}</strong>
        <span>${esc(card.sub)}</span>
      </div>`).join('');

    statusEl.innerHTML = `
      <h3>Orders by status</h3>
      <div class="status-rows">
        ${Object.keys(STATUS).map((status) => {
          const count = byStatus[status] || 0;
          const pct = total ? Math.round((count / total) * 100) : 0;
          return `
            <div class="status-row">
              <span class="s-label">${esc(STATUS[status].label)}</span>
              <span class="s-track"><span class="s-fill fill-${esc(status)}" style="--w:${pct}%"></span></span>
              <span class="s-count">${count}</span>
            </div>`;
        }).join('')}
      </div>`;

    note.innerHTML = `
      <h3>Report kaise banti hai</h3>
      <ul class="note-list">
        <li><b>Revenue</b> sirf delivered orders ka total hai — failed ya pending orders nahi ginte.</li>
        <li><b>Best seller</b> woh delivered dish hai jiski sabse zyada quantity biki.</li>
        <li>Har report <code>report.json</code> mein bhi save hoti hai.</li>
        <li>Payment company nakli hai — koi asli paisa nahi jata.</li>
      </ul>`;
  }

  /* ---------------------------------------------------------------- views --- */

  function switchView(name) {
    if (!['menu', 'orders', 'kitchen', 'report'].includes(name)) name = 'menu';
    state.view = name;
    $$('.view').forEach((view) => view.classList.toggle('hidden', view.id !== `view-${name}`));
    $$('.tab').forEach((tab) => {
      const on = tab.dataset.view === name;
      tab.classList.toggle('active', on);
      tab.setAttribute('aria-current', on ? 'page' : 'false');
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (name === 'orders') {
      loadOrders();
    } else if (name === 'kitchen') {
      enterKitchen();
    } else if (name === 'report') {
      loadReport();
    }
  }

  async function enterKitchen() {
    renderKitchen();
    if (state.user) {
      await loadOrders();
      renderKitchen();
    }
  }

  /* --------------------------------------------------------------- events --- */

  function bindEvents() {
    // One delegated click handler for everything that is re-rendered dynamically.
    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      const viewBtn = target.closest('[data-view]');
      if (viewBtn) {
        event.preventDefault();
        switchView(viewBtn.dataset.view);
        return;
      }

      const authOpen = target.closest('[data-auth-open]');
      if (authOpen) {
        event.preventDefault();
        openAuth(authOpen.dataset.authOpen || 'login', authOpen.dataset.pending || null);
        return;
      }

      if (target.closest('#logout-btn')) {
        logout();
        return;
      }

      if (target.closest('#hero-order-btn')) {
        const anchor = $('#menu-anchor');
        if (anchor) anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }

      if (target.closest('#refresh-orders-btn')) {
        if (!state.user) {
          openAuth('login', 'orders');
          return;
        }
        loadOrders();
        toast('Orders refresh ho gaye', 'info');
        return;
      }

      if (target.closest('#refresh-report-btn')) {
        loadReport();
        return;
      }

      if (target.closest('#cook-btn')) {
        cookOrders();
        return;
      }

      const retry = target.closest('[data-retry="menu"]');
      if (retry) {
        loadMenu();
        return;
      }

      // Cart bar controls
      const removeBtn = target.closest('[data-cart-remove]');
      if (removeBtn) {
        delete state.cart[removeBtn.dataset.cartRemove];
        saveCart();
        renderCart();
        return;
      }
      if (target.closest('#cart-clear')) {
        state.cart = {};
        saveCart();
        renderCart();
        return;
      }
      if (target.closest('#cart-place')) {
        placeOrder();
        return;
      }
    });

    // Brand logo goes home
    const brand = $('#brand-link');
    if (brand) {
      brand.addEventListener('click', (event) => {
        event.preventDefault();
        switchView('menu');
      });
    }

    // Dish cards: quantity stepper + "Add to cart"
    const dishGrid = $('#dish-grid');
    if (dishGrid) {
      dishGrid.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;
        const card = target.closest('.dish-card');
        if (!card) return;
        const stepper = $('.stepper', card);
        if (!stepper) return;

        const stepBtn = target.closest('[data-step]');
        if (stepBtn) {
          const current = Number(stepper.dataset.qty) || 1;
          const next = Math.min(MAX_QTY, Math.max(1, current + Number(stepBtn.dataset.step)));
          stepper.dataset.qty = String(next);
          const value = $('.step-val', stepper);
          if (value) value.textContent = String(next);
          return;
        }

        if (target.closest('.add-btn')) {
          addToCart(card.dataset.dish, Number(stepper.dataset.qty) || 1);
        }
      });
    }

    // Auth modal
    const authForm = $('#auth-form');
    if (authForm) authForm.addEventListener('submit', submitAuth);

    const modal = $('#auth-modal');
    if (modal) {
      modal.addEventListener('mousedown', (event) => {
        if (event.target === modal) closeAuth();
      });
    }
    const authClose = $('#auth-close');
    if (authClose) authClose.addEventListener('click', closeAuth);

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && modal && !modal.classList.contains('hidden')) {
        closeAuth();
      }
    });

    $$('.auth-tab').forEach((tab) => {
      tab.addEventListener('click', () => setAuthMode(tab.dataset.mode));
    });
  }

  /* ----------------------------------------------------------------- init --- */

  async function init() {
    bindEvents();
    renderCart();
    loadDelivery(); // slow (live weather); fills the hero card when ready

    const [meResult, menuResult] = await Promise.allSettled([
      api('/api/auth/me'),
      api('/api/menu'),
    ]);

    if (meResult.status === 'fulfilled') {
      state.user = meResult.value.user || null;
    }
    renderAccount();

    if (menuResult.status === 'fulfilled') {
      state.dishes = menuResult.value.dishes || [];
      renderDishes();
      renderCart();
    } else {
      await loadMenu(); // renders the error card with a retry button
    }

    if (state.user) await loadOrders();
    else renderOrders();

    switchView('menu');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
