// Supercar sprite renderer using transparent PNG assets with ground shadow,
// headlight beam, and dynamic brake light glow when waiting/stopped.

const CAR_SPRITES = {
  'supercar-orange': './assets/car-orange.png',
  'supercar-black': './assets/car-black.png',
};

export function createVehicleElement(vehicle) {
  const el = document.createElement('div');
  el.className = `vehicle-node lane-${vehicle.lane} state-${vehicle.state}`;
  el.dataset.id = String(vehicle.id);

  const src = CAR_SPRITES[vehicle.type] || CAR_SPRITES['supercar-orange'];
  el.innerHTML = `
    <span class="vehicle-tag mono">${vehicle.label}</span>
    <div class="vehicle-sprite-wrap">
      <span class="vehicle-brake-glow" aria-hidden="true"></span>
      <span class="vehicle-headlight-beam" aria-hidden="true"></span>
      <img class="vehicle-img" src="${src}" alt="Vehicle ${vehicle.label}" draggable="false" />
      <span class="vehicle-shadow" aria-hidden="true"></span>
    </div>
  `;
  return el;
}

export function updateVehicleElement(el, vehicle) {
  el.style.left = `${vehicle.x}%`;
  el.className = `vehicle-node lane-${vehicle.lane} state-${vehicle.state}`;
}
