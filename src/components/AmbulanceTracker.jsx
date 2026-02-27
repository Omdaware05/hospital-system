import React, { useMemo, useState } from "react";

const CITY_HOSPITAL = {
  name: "City Hospital",
  address: "Amravati Center, Amravati",
  lat: 20.9308,
  lng: 77.7644,
};
const SIPNA_COLLEGE = {
  name: "Sipna College",
  address: "Sipna Area, Amravati",
  lat: 20.8818647,
  lng: 77.74717299999999,
};

function toRad(v) {
  return (v * Math.PI) / 180;
}

function haversineKm(a, b) {
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(h));
}

const AmbulanceTracker = ({ simpleMode = false }) => {
  const [lastUpdate] = useState(new Date());
  const trackerError = null;

  const destinationHospital = useMemo(() => CITY_HOSPITAL, []);
  const patientLocation = useMemo(
    () => ({ lat: SIPNA_COLLEGE.lat, lng: SIPNA_COLLEGE.lng }),
    []
  );
  const straightLineKm = haversineKm(patientLocation, destinationHospital);
  const routeKm = Math.max(1, straightLineKm * 1.3); // city-road factor for demo ETA
  const avgAmbulanceSpeedKmh = 35;
  const etaMin = Math.max(3, Math.round((routeKm / avgAmbulanceSpeedKmh) * 60));
  const eta = simpleMode ? "--" : `${etaMin} min`;
  const distance = simpleMode ? "--" : `${routeKm.toFixed(1)} km`;
  const embedSrc = simpleMode
    ? "https://maps.google.com/maps?q=Amravati&z=12&output=embed"
    : `https://maps.google.com/maps?saddr=${patientLocation.lat},${patientLocation.lng}&daddr=${destinationHospital.lat},${destinationHospital.lng}&output=embed`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 h-[600px]">
      <div className="lg:col-span-3 relative rounded-2xl overflow-hidden shadow-2xl border-4 border-white">
        <iframe
          title="Ambulance Route Map"
          src={embedSrc}
          className="w-full h-full bg-white"
          style={{ minHeight: "500px", border: 0 }}
          loading="eager"
          referrerPolicy="no-referrer-when-downgrade"
        />
        <div className="absolute top-4 left-4 flex gap-3">
          <div className="bg-white/90 backdrop-blur px-4 py-2 rounded-xl shadow-lg border border-teal-100 flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${trackerError ? "bg-amber-500" : "bg-green-500"} animate-pulse`} />
            <span className="text-xs font-bold text-teal-800 tracking-wider">
              {trackerError ? "ROUTE ISSUE" : simpleMode ? "MAP VIEW" : "DEMO ROUTE READY"}
            </span>
          </div>
        </div>
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-white/90 backdrop-blur-lg px-8 py-4 rounded-2xl shadow-2xl border border-teal-100 flex items-center gap-8">
          <div className="text-center">
            <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mb-1">ETA</p>
            <p className="text-2xl font-black text-teal-800">{eta || "--"}</p>
          </div>
          <div className="w-px h-10 bg-teal-100" />
          <div className="text-center">
            <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mb-1">Distance</p>
            <p className="text-2xl font-black text-teal-800">{distance || "--"}</p>
          </div>
        </div>
      </div>

      <div className="lg:col-span-1 space-y-4">
        <div className="p-6 rounded-2xl bg-teal-600 text-white shadow-xl relative overflow-hidden">
          <div className="relative z-10">
            <div className="flex justify-between items-start mb-6">
              <div className="bg-white/20 px-3 py-1 rounded-full text-[10px] font-bold tracking-tighter uppercase">
                {simpleMode ? "--" : trackerError ? "Check Route" : "In Transit"}
              </div>
              <div className="w-8 h-8 bg-white/10 rounded-lg flex items-center justify-center">A</div>
            </div>
            <h3 className="text-xs font-medium text-teal-100 uppercase tracking-widest mb-1">Emergency Pickup</h3>
            <p className="text-xl font-bold mb-4">{simpleMode ? "--" : SIPNA_COLLEGE.name}</p>
            <div className="space-y-3">
              <div className="flex justify-between text-xs">
                <span className="text-teal-100">Emergency Type</span>
                <span className="font-bold">{simpleMode ? "--" : "Emergency Arrival"}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-teal-100">Status</span>
                <span className="font-bold">{simpleMode ? "--" : "En Route to Hospital"}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-teal-100">Last update</span>
                <span className="font-bold">{simpleMode ? "--" : lastUpdate ? lastUpdate.toLocaleTimeString() : "--"}</span>
              </div>
            </div>
            <div className="mt-4 space-y-3">
              {trackerError && <p className="text-[11px] leading-relaxed text-amber-100">{trackerError}</p>}
              <p className="text-[11px] leading-relaxed text-teal-100">
                {simpleMode ? "--" : "Route from Sipna College to City Hospital (Amravati Center)."}
              </p>
            </div>
          </div>
          <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-white/10 rounded-full blur-3xl" />
        </div>

        <div className="p-6 rounded-2xl bg-white border border-teal-50 shadow-sm space-y-4">
          <h4 className="text-xs font-bold text-gray-400 uppercase tracking-widest">Destination</h4>
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 flex items-center justify-center text-teal-600 flex-shrink-0">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
                />
              </svg>
            </div>
            <div>
              <p className="font-bold text-gray-800">{destinationHospital.name}</p>
              <p className="text-[10px] text-gray-400 leading-tight">{destinationHospital.address}, Amravati</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AmbulanceTracker;
