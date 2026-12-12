'use strict';

function petMotion({ held, moving, direction, landing, alert, singing }) {
  if (held) return moving ? (direction < 0 ? 'moving-left' : 'moving-right') : 'lifted';
  if (landing) return 'landing';
  if (alert === 'approval') return 'approval';
  if (alert === 'done') return 'celebrate';
  return singing ? 'singing' : 'idle';
}

if (typeof module === 'object') module.exports = petMotion;
