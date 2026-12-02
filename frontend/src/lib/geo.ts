export interface Coordinates {
  latitude: number;
  longitude: number;
}

export function requestBrowserLocation(): Promise<Coordinates> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is not supported by your browser. Please enter coordinates or address manually.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Location permission was denied. Please enter your address/coordinates manually.'));
        } else {
          reject(new Error('Unable to detect location. Please enter your address manually.'));
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  });
}

export const CAMPUS_PRESET_LOCATIONS = [
  { label: 'North Campus Hostel Block A', latitude: 28.686273, longitude: 77.221783 },
  { label: 'North Campus Hostel Block B (~50m)', latitude: 28.686723, longitude: 77.221883 },
  { label: 'North Campus Hostel Block C (~75m)', latitude: 28.686923, longitude: 77.222183 },
  { label: 'PG Residency Lane 2 (~115m)', latitude: 28.68715, longitude: 77.22245 },
];
