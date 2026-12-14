import { icon } from '../icons/lucide.js';

const QA_ITEMS = [
  {
    q: 'What is a Sliding Window Counter?',
    a: 'It is a hybrid rate-limiting algorithm that tracks request counts in only two fixed windows — the previous window (P) and the current window (N) — and blends them using a time-based overlap weight to estimate traffic in a rolling window.',
  },
  {
    q: 'Why do e-commerce platforms need rate limiting?',
    a: 'Checkout endpoints like POST /api/orders protect inventory, payment gateways, and databases from bot scalpers, accidental double-clicks, retry storms, and abuse — ensuring fair access for real shoppers.',
  },
  {
    q: 'How does the previous window contribute to the calculation?',
    a: 'When you are E minutes into a W-minute window, (W − E) / W of the previous window still falls inside the last W minutes. We multiply P by this remaining fraction so recent orders from the previous window gradually decay rather than vanishing abruptly.',
  },
  {
    q: 'Why does the algorithm use a weighted count?',
    a: 'A plain Fixed Window resets to zero at the boundary, allowing up to 2× the limit in a short burst across two adjacent windows. Weighting the previous window smooths out boundary spikes while using only O(1) memory per user.',
  },
  {
    q: 'What happens when the request limit is exceeded?',
    a: 'The Rate Limiter immediately short-circuits the request and returns HTTP 429 Too Many Requests before it reaches the Order Service or Database, preventing duplicate orders and protecting downstream systems.',
  },
  {
    q: 'What are the advantages and disadvantages?',
    a: 'Advantages: constant O(1) memory per user, fast O(1) math, and eliminates Fixed Window 2× boundary bursts. Disadvantage: it is a lightweight approximation (assumes previous-window requests were evenly distributed) rather than exact per-timestamp tracking.',
  },
];

const COMPARISON_ROWS = [
  ['Fixed Window Counter', 'Counts requests in fixed time intervals', 'Simple but has boundary bursts'],
  ['Sliding Window Log', 'Stores individual request timestamps', 'Accurate but memory-intensive'],
  ['Sliding Window Counter', 'Combines previous and current window counts', 'Efficient approximation'],
  ['Token Bucket', 'Uses tokens to control request rates', 'Supports controlled bursts'],
];

export function createEducationalExplanation(container) {
  container.innerHTML = `
    <section class="card edu-card" aria-label="Educational Explanation">
      <div class="card-head">
        <div class="card-title-row">
          ${icon('book-open', 18, 'icon-blue')}
          <h2>How Sliding Window Counter Works — Beginner's Guide</h2>
        </div>
        <span class="badge-blue">Concept Guide</span>
      </div>

      <div class="edu-qa-grid">
        ${QA_ITEMS.map(
          (item) => `
            <article class="qa-card">
              <h3>${item.q}</h3>
              <p>${item.a}</p>
            </article>
          `
        ).join('')}
      </div>

      <div class="edu-compare-block">
        <h3 class="edu-subhead">Rate Limiting Algorithm Comparison</h3>
        <div class="table-wrap">
          <table class="activity-table compare-table">
            <thead>
              <tr>
                <th>Algorithm</th>
                <th>Main Idea</th>
                <th>Characteristics</th>
              </tr>
            </thead>
            <tbody>
              ${COMPARISON_ROWS.map(
                ([alg, idea, char], idx) => `
                  <tr class="${idx === 2 ? 'row-highlight' : ''}">
                    <td><strong>${alg}</strong></td>
                    <td>${idea}</td>
                    <td>${char}</td>
                  </tr>
                `
              ).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;
}
