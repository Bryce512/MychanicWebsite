(function () {
  var mapNode = document.getElementById("mechanic-map");
  var status = document.getElementById("mechanic-status");
  if (!mapNode) return;
  if (!window.L) {
    if (status) status.textContent = "The map couldn't load.";
    return;
  }

  var area = mapNode.getAttribute("data-area") || "";
  var list = document.getElementById("mechanic-list");
  var center = {
    pittsburgh: [40.440624, -79.995888],
    provo: [40.233844, -111.658534],
  }[area] || [39.8, -98.5];

  var map = L.map(mapNode, { scrollWheelZoom: false }).setView(center, 11);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  function setStatus(text) {
    if (status) status.textContent = text;
  }

  function labelFor(mechanic) {
    return mechanic.businessName || mechanic.name || "Mobile mechanic";
  }

  fetch("/api/mechanics?area=" + encodeURIComponent(area))
    .then(function (response) {
      if (!response.ok) throw new Error("status");
      return response.json();
    })
    .then(function (payload) {
      var mechanics = (payload && payload.mechanics) || [];
      var bounds = [];
      mechanics.forEach(function (mechanic) {
        var title = labelFor(mechanic);
        var detail = [mechanic.specialty, mechanic.city].filter(Boolean).join(" · ");
        if (mechanic.latitude != null && mechanic.longitude != null) {
          var marker = L.marker([mechanic.latitude, mechanic.longitude]).addTo(map);
          marker.bindPopup(
            "<strong>" + escapeHtml(title) + "</strong>" +
              (detail ? "<br>" + escapeHtml(detail) : "")
          );
          bounds.push([mechanic.latitude, mechanic.longitude]);
        }
        if (list) {
          var item = document.createElement("li");
          var name = document.createElement("strong");
          name.textContent = title;
          item.appendChild(name);
          if (detail) {
            var note = document.createElement("span");
            note.textContent = detail;
            item.appendChild(note);
          }
          if (mechanic.rating > 0) {
            var rating = document.createElement("span");
            rating.textContent =
              mechanic.rating.toFixed(1) +
              " · " +
              mechanic.reviewCount +
              (mechanic.reviewCount === 1 ? " review" : " reviews");
            item.appendChild(rating);
          }
          list.appendChild(item);
        }
      });
      if (bounds.length === 1) map.setView(bounds[0], 12);
      else if (bounds.length > 1) map.fitBounds(bounds, { padding: [28, 28] });
      if (!mechanics.length) {
        setStatus("No approved mechanics are on the map for this area yet. The app is where new ones show up.");
      } else {
        setStatus(
          mechanics.length === 1
            ? "1 mechanic on the map. Message them in the app."
            : mechanics.length + " mechanics on the map. Message them in the app."
        );
      }
    })
    .catch(function () {
      setStatus("The map is here, but the mechanic list didn't load.");
    });

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
})();
