import { icon } from '../icons/lucide.js';
import { PRODUCT } from '../engine/slidingWindowEngine.js';

const HEADPHONES_SVG = `
  <svg viewBox="0 0 120 120" width="92" height="92" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="6" y="6" width="108" height="108" rx="20" fill="#F7EAF0"/>
    <path d="M28 65V58C28 40.3269 42.3269 26 60 26C77.6731 26 92 40.3269 92 58V65" stroke="#4A152E" stroke-width="6" stroke-linecap="round"/>
    <path d="M34 58C34 43.6406 45.6406 32 60 32C74.3594 32 86 43.6406 86 58" stroke="#C77D9C" stroke-width="3" stroke-linecap="round"/>
    <rect x="20" y="58" width="16" height="30" rx="8" fill="#6E1F42"/>
    <rect x="33" y="62" width="7" height="22" rx="3.5" fill="#DFB4C6"/>
    <rect x="84" y="58" width="16" height="30" rx="8" fill="#6E1F42"/>
    <rect x="80" y="62" width="7" height="22" rx="3.5" fill="#DFB4C6"/>
    <circle cx="28" cy="73" r="2.5" fill="#F7EAF0"/>
    <circle cx="92" cy="73" r="2.5" fill="#F7EAF0"/>
  </svg>
`;

export function createEcommerceOrderCard(container, handlers) {
  container.innerHTML = `
    <section class="card ecom-card" aria-label="E-commerce Order Simulation">
      <div class="card-head">
        <div class="card-title-row">
          ${icon('shopping-cart', 18, 'icon-blue')}
          <h2>E-commerce Checkout</h2>
        </div>
        <span class="cart-pill" id="ecom-cart-pill">
          ${icon('shopping-cart', 13)}
          <span>Cart: <strong class="mono" id="ecom-cart-count">0</strong></span>
        </span>
      </div>

      <div class="product-row">
        <div class="product-thumb">${HEADPHONES_SVG}</div>

        <div class="product-details">
          <div class="product-tag">IN STOCK · FAST SHIPPING</div>
          <h3 class="product-name">${PRODUCT.name}</h3>
          <p class="product-sub">${PRODUCT.subtitle}</p>
          <div class="product-price-row">
            <span class="product-price mono">$${PRODUCT.price.toFixed(2)}</span>
            <span class="product-endpoint mono">POST /api/orders</span>
          </div>
        </div>
      </div>

      <div class="ecom-actions-row">
        <div class="qty-control" aria-label="Quantity Selector">
          <button type="button" class="qty-btn" id="qty-dec" aria-label="Decrease quantity">&minus;</button>
          <span class="qty-val mono" id="qty-val">1</span>
          <button type="button" class="qty-btn" id="qty-inc" aria-label="Increase quantity">+</button>
        </div>

        <button type="button" class="btn btn-secondary" id="btn-add-cart">
          ${icon('shopping-cart', 15)}
          <span>Add to Cart</span>
        </button>

        <button type="button" class="btn btn-primary btn-place-order" id="btn-place-order">
          ${icon('shopping-bag', 15)}
          <span>Place Order · <span class="mono" id="order-total">$59.99</span></span>
        </button>
      </div>

      <!-- Simulated API Response Box -->
      <div class="api-response-box empty" id="api-response-box" aria-live="polite">
        <div class="api-resp-placeholder">
          ${icon('info', 15)}
          <span>Click <strong>Place Order</strong> to send a simulated <code>POST /api/orders</code> request.</span>
        </div>
      </div>
    </section>
  `;

  const cartCountEl = container.querySelector('#ecom-cart-count');
  const qtyValEl = container.querySelector('#qty-val');
  const totalEl = container.querySelector('#order-total');
  const btnDec = container.querySelector('#qty-dec');
  const btnInc = container.querySelector('#qty-inc');
  const btnCart = container.querySelector('#btn-add-cart');
  const btnOrder = container.querySelector('#btn-place-order');
  const respBox = container.querySelector('#api-response-box');

  let currentQty = 1;
  let lastRespKey = '';

  btnDec.addEventListener('click', () => handlers.onSetQuantity(currentQty - 1));
  btnInc.addEventListener('click', () => handlers.onSetQuantity(currentQty + 1));
  btnCart.addEventListener('click', handlers.onAddToCart);
  btnOrder.addEventListener('click', handlers.onPlaceOrder);

  return {
    update(snap) {
      currentQty = snap.quantity;
      qtyValEl.textContent = String(snap.quantity);
      totalEl.textContent = `$${(PRODUCT.price * snap.quantity).toFixed(2)}`;
      cartCountEl.textContent = String(snap.cartCount);
      btnDec.disabled = snap.quantity <= 1;
      btnInc.disabled = snap.quantity >= 10;

      const resp = snap.lastResponse;
      const respKey = resp
        ? `${resp.httpStatus}:${resp.orderId || ''}:${resp.timestamp}:${snap.stats.totalRequests}`
        : 'none';
      if (respKey === lastRespKey) return;
      lastRespKey = respKey;

      if (!resp) {
        respBox.className = 'api-response-box empty';
        respBox.innerHTML = `
          <div class="api-resp-placeholder">
            ${icon('info', 15)}
            <span>Click <strong>Place Order</strong> to send a simulated <code>POST /api/orders</code> request.</span>
          </div>
        `;
        return;
      }

      if (resp.httpStatus === 201) {
        respBox.className = 'api-response-box resp-201';
        respBox.innerHTML = `
          <div class="resp-top">
            <span class="http-badge badge-201 mono">HTTP 201 Created</span>
            <span class="resp-time mono">${resp.timestamp}</span>
          </div>
          <div class="resp-grid">
            <div><span class="resp-k">Order ID</span><strong class="mono">${resp.orderId}</strong></div>
            <div><span class="resp-k">Status</span><strong class="text-green">${resp.orderStatus}</strong></div>
            <div><span class="resp-k">Total</span><strong class="mono">$${resp.total.toFixed(2)} (x${resp.quantity})</strong></div>
          </div>
        `;
      } else {
        respBox.className = 'api-response-box resp-429';
        respBox.innerHTML = `
          <div class="resp-top">
            <span class="http-badge badge-429 mono">HTTP 429 Too Many Requests</span>
            <span class="resp-time mono">${resp.timestamp}</span>
          </div>
          <p class="resp-err-msg">${resp.message}</p>
          <div class="resp-err-meta mono">
            Est: ${resp.estimatedCount.toFixed(2)} / ${resp.limit} · No order created · Retry in ~${resp.retryAfterMin.toFixed(1)} min
          </div>
        `;
      }
    },
  };
}
