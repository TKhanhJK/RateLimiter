import { icon } from '../icons/lucide.js';

const MAPPING_ROWS = [
  ['Toll station', 'Bucket'],
  ['Toll pass', 'Token'],
  ['Maximum stored passes', 'Bucket Capacity'],
  ['New passes issued over time', 'Refill Rate'],
  ['Vehicle arrival', 'Request'],
  ['Pass consumed', 'Token Consumption'],
  ['No passes available', 'Rate Limit'],
];

export function createEducationalExplanation(container) {
  container.innerHTML = `
    <section class="card edu-card" aria-label="Educational Explanation">
      <div class="card-head">
        <div class="card-title-row">
          ${icon('book-open', 18, 'icon-royal')}
          <h2>How the Toll Station Maps to Token Bucket</h2>
        </div>
        <span class="badge-muted">Concept Guide</span>
      </div>

      <div class="edu-layout">
        <div class="edu-table-wrap">
          <table class="edu-table">
            <thead>
              <tr>
                <th>Real-world element</th>
                <th>Token Bucket concept</th>
              </tr>
            </thead>
            <tbody>
              ${MAPPING_ROWS.map(
                ([real, concept]) => `
                  <tr>
                    <td>${real}</td>
                    <td><strong>${concept}</strong></td>
                  </tr>
                `
              ).join('')}
            </tbody>
          </table>
        </div>

        <div class="edu-callouts">
          <div class="edu-quote-box">
            <div class="callout-head">
              ${icon('zap', 17, 'icon-royal')}
              <h3>Why Token Bucket?</h3>
            </div>
            <p>
              "Token Bucket allows temporary traffic bursts when tokens have accumulated, while maintaining a controlled average request rate over time."
            </p>
          </div>

          <div class="edu-note-box">
            <div class="callout-head">
              ${icon('info', 17, 'icon-orange')}
              <h3>Note on Waiting Queue vs. Standard Rejection</h3>
            </div>
            <p>
              Standard API Token Bucket rate limiters immediately reject requests (e.g., HTTP <code>429 Too Many Requests</code>) when the bucket does not have enough tokens.
              In this educational toll-station simulation, vehicles are <strong>optionally queued and retried</strong> once tokens replenish — you can toggle <strong>When Bucket Empty</strong> in the Configuration Panel to compare <em>Queue &amp; Retry</em> against <em>Strict Reject</em>.
            </p>
          </div>
        </div>
      </div>
    </section>
  `;
}
