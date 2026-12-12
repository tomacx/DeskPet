function positionForDrag(drag, cursor, area) {
  const dx = cursor.x - drag.cursor.x;
  const dy = cursor.y - drag.cursor.y;
  if (!drag.moved && Math.hypot(dx, dy) < 5) return null;
  const { bounds } = drag;
  return {
    x: Math.max(area.x, Math.min(bounds.x + dx, area.x + area.width - bounds.width)),
    y: Math.max(area.y, Math.min(bounds.y + dy, area.y + area.height - bounds.height))
  };
}

module.exports = { positionForDrag };
