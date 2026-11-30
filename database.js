'use strict';

window.KampusDatabase = (() => {
  const config = window.KAMPUSKIRIM_DATABASE ?? {};
  const supabaseUrl = String(config.supabaseUrl ?? '').trim().replace(/\/+$/, '');
  const anonKey = String(config.anonKey ?? '').trim();
  const pendingSaves = new Map();

  function isConfigured() {
    return Boolean(supabaseUrl && anonKey);
  }

  async function saveOrder(order) {
    if (!isConfigured()) return { configured: false, saved: false };
    const pending = pendingSaves.get(order.id);
    if (pending) return pending;

    const operation = (async () => {
      const values = order.values ?? {};
      const delivery = order.delivery ?? {};
      const coordinates = point => Number.isFinite(point?.lat) && Number.isFinite(point?.lng)
        ? [point.lat, point.lng] : [null, null];
      const [originLat, originLng] = coordinates(delivery.origin);
      const [destinationLat, destinationLng] = coordinates(delivery.point);

      const response = await fetch(`${supabaseUrl}/rest/v1/orders`, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          id: order.id,
          service: order.service,
          status: order.status === 'sent' ? 'sent' : 'opened',
          client_created_at: order.createdAt ?? null,
          customer_name: values.customer || null,
          customer_phone: values.phone || null,
          pickup_address: values.pickup || null,
          destination_address: values.destination || null,
          origin_lat: originLat,
          origin_lng: originLng,
          destination_lat: destinationLat,
          destination_lng: destinationLng,
          distance_meters: Number.isFinite(delivery.distanceMeters) ? delivery.distanceMeters : null,
          delivery_fee: Number.isFinite(delivery.fee) ? delivery.fee : null,
          admin_phone: order.admin || null,
          payload: order,
        }),
      });

      if (response.status === 409) return { configured: true, saved: true, alreadySaved: true };
      if (!response.ok) throw new Error(`Supabase returned ${response.status}`);
      return { configured: true, saved: true };
    })();

    pendingSaves.set(order.id, operation);
    try {
      return await operation;
    } finally {
      if (pendingSaves.get(order.id) === operation) pendingSaves.delete(order.id);
    }
  }

  async function markOrderSent(orderId) {
    if (!isConfigured()) return { configured: false, updated: false };
    if (!/^[a-f0-9]{32}$/.test(orderId)) {
      return { configured: true, updated: false, legacyId: true };
    }
    const pending = pendingSaves.get(orderId);
    if (pending) await pending;

    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/mark_order_sent`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_order_id: orderId }),
    });
    if (!response.ok) throw new Error(`Supabase returned ${response.status}`);
    return { configured: true, updated: (await response.json()) === true };
  }

  return Object.freeze({ isConfigured, saveOrder, markOrderSent });
})();
