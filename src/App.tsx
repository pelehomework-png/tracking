import React, { useState, useEffect, useRef } from "react";
import { 
  Navigation, 
  MapPin, 
  Gauge, 
  Mountain, 
  Play, 
  Square, 
  LogOut, 
  CheckCircle2, 
  AlertCircle,
  ExternalLink,
  Settings
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const SPREADSHEET_ID = "1hUZ5j4A4qWJwSRwWAUIWOo2IAwADhqnG_9ezQ_MWXHw";

interface TrackingData {
  latitude: number;
  longitude: number;
  speed: number | null;
  altitude: number | null;
  timestamp: string;
}

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [isTracking, setIsTracking] = useState(false);
  const [currentData, setCurrentData] = useState<TrackingData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [envWarning, setEnvWarning] = useState(false);
  
  const watchId = useRef<number | null>(null);
  const wakeLock = useRef<any>(null);

  useEffect(() => {
    checkAuthStatus();
    // Simple check if env vars might be missing (we can't read them directly but can infer from behavior)
    // In a real app, we'd have an endpoint to check config status
    
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        setIsAuthenticated(true);
        setError(null);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const checkAuthStatus = async () => {
    try {
      const res = await fetch("/api/auth/status");
      const data = await res.json();
      setIsAuthenticated(data.isAuthenticated);
    } catch (err) {
      console.error("Auth check failed", err);
      setIsAuthenticated(false);
    }
  };

  const handleLogin = async () => {
    try {
      const res = await fetch("/api/auth/google");
      const { url } = await res.json();
      window.open(url, 'google_oauth', 'width=600,height=700');
    } catch (err) {
      setError("Failed to start login process");
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setIsAuthenticated(false);
      stopTracking();
    } catch (err) {
      setError("Logout failed");
    }
  };

  const requestWakeLock = async () => {
    if ('wakeLock' in navigator) {
      try {
        wakeLock.current = await (navigator as any).wakeLock.request('screen');
      } catch (err) {
        console.warn("Wake Lock failed", err);
      }
    }
  };

  const releaseWakeLock = () => {
    if (wakeLock.current) {
      wakeLock.current.release();
      wakeLock.current = null;
    }
  };

  const startTracking = async () => {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported by your browser");
      return;
    }

    setError(null);
    setIsTracking(true);
    await requestWakeLock();

    watchId.current = navigator.geolocation.watchPosition(
      (position) => {
        const newData: TrackingData = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          speed: position.coords.speed ? Math.round(position.coords.speed * 3.6) : 0, // Convert m/s to km/h
          altitude: position.coords.altitude ? Math.round(position.coords.altitude) : 0,
          timestamp: new Date().toISOString(),
        };
        setCurrentData(newData);
        saveDataToSheet(newData);
      },
      (err) => {
        setError(`Location error: ${err.message}`);
        stopTracking();
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  };

  const stopTracking = () => {
    if (watchId.current !== null) {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    }
    releaseWakeLock();
    setIsTracking(false);
  };

  const saveDataToSheet = async (data: TrackingData) => {
    setIsSaving(true);
    try {
      const res = await fetch("/api/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spreadsheetId: SPREADSHEET_ID,
          data,
        }),
      });

      if (!res.ok) {
        if (res.status === 401) {
          setIsAuthenticated(false);
          stopTracking();
          throw new Error("Session expired. Please login again.");
        }
        throw new Error("Failed to save data");
      }
      setLastSaved(new Date().toLocaleTimeString());
    } catch (err: any) {
      console.error("Save error", err);
      setError(err.message);
    } finally {
      setIsSaving(false);
    }
  };

  if (isAuthenticated === null) {
    return (
      <div className="min-h-screen bg-[#050505] flex items-center justify-center">
        <div className="animate-pulse text-white/50 font-mono uppercase tracking-widest text-xs">Initializing...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#050505] text-white font-sans selection:bg-emerald-500/30">
      {/* Header */}
      <header className="border-b border-white/10 p-6 flex justify-between items-center">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-emerald-500 rounded-xl flex items-center justify-center shadow-[0_0_20px_rgba(16,185,129,0.3)]">
            <Navigation className="text-black w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Travel Tracker</h1>
            <p className="text-xs text-white/40 font-mono uppercase tracking-wider">Real-time Telemetry</p>
          </div>
        </div>
        
        {isAuthenticated && (
          <button 
            onClick={handleLogout}
            className="p-2 hover:bg-white/5 rounded-lg transition-colors text-white/40 hover:text-white"
            title="Logout"
          >
            <LogOut className="w-5 h-5" />
          </button>
        )}
      </header>

      <main className="max-w-md mx-auto p-6 space-y-8">
        {!isAuthenticated ? (
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-6 text-center py-12"
          >
            <div className="w-20 h-20 bg-white/5 rounded-full flex items-center justify-center mx-auto mb-6">
              <Settings className="w-10 h-10 text-white/20 animate-spin-slow" />
            </div>
            <h2 className="text-2xl font-semibold">Connect your data</h2>
            <p className="text-white/50 text-sm leading-relaxed">
              To save your journey data, we need access to your Google Sheets.
              Data will be saved to your specified spreadsheet.
            </p>
            <button
              onClick={handleLogin}
              className="w-full py-4 bg-white text-black font-bold rounded-2xl hover:bg-white/90 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
            >
              Sign in with Google
            </button>
            
            <div className="pt-4 border-t border-white/5">
              <p className="text-[10px] text-white/20 uppercase tracking-widest mb-2">Troubleshooting</p>
              <p className="text-[11px] text-white/40 leading-relaxed">
                If you keep seeing "Session expired", please ensure you have set <code className="text-emerald-500/60">GOOGLE_CLIENT_ID</code> and <code className="text-emerald-500/60">GOOGLE_CLIENT_SECRET</code> in the Secrets panel.
              </p>
            </div>
          </motion.div>
        ) : (
          <div className="space-y-8">
            {/* Status Card */}
            <div className="bg-white/5 border border-white/10 rounded-3xl p-6 space-y-6">
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-2">
                  <div className={cn(
                    "w-2 h-2 rounded-full",
                    isTracking ? "bg-emerald-500 animate-pulse" : "bg-white/20"
                  )} />
                  <span className="text-xs font-mono uppercase tracking-wider text-white/40">
                    {isTracking ? "Tracking Active" : "Ready to Track"}
                  </span>
                </div>
                {lastSaved && (
                  <span className="text-[10px] font-mono text-white/20">
                    Last sync: {lastSaved}
                  </span>
                )}
              </div>

              {/* Stats Grid */}
              <div className="grid grid-cols-2 gap-4">
                <StatBox 
                  icon={<Gauge className="w-4 h-4" />} 
                  label="Speed" 
                  value={currentData?.speed ?? 0} 
                  unit="km/h" 
                />
                <StatBox 
                  icon={<Mountain className="w-4 h-4" />} 
                  label="Altitude" 
                  value={currentData?.altitude ?? 0} 
                  unit="m" 
                />
              </div>

              <div className="bg-black/40 rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <MapPin className="w-4 h-4 text-white/30" />
                  <div className="flex-1">
                    <p className="text-[10px] uppercase tracking-widest text-white/30 mb-1">Coordinates</p>
                    <p className="font-mono text-sm">
                      {currentData ? `${currentData.latitude.toFixed(6)}, ${currentData.longitude.toFixed(6)}` : "---, ---"}
                    </p>
                  </div>
                </div>
              </div>

              {/* Action Button */}
              <button
                onClick={isTracking ? stopTracking : startTracking}
                className={cn(
                  "w-full py-5 rounded-2xl font-bold text-lg transition-all active:scale-[0.98] flex items-center justify-center gap-3",
                  isTracking 
                    ? "bg-red-500/10 text-red-500 border border-red-500/20 hover:bg-red-500/20" 
                    : "bg-emerald-500 text-black shadow-[0_10px_30px_rgba(16,185,129,0.2)] hover:bg-emerald-400"
                )}
              >
                {isTracking ? (
                  <>
                    <Square className="w-5 h-5 fill-current" />
                    Stop Tracking
                  </>
                ) : (
                  <>
                    <Play className="w-5 h-5 fill-current" />
                    Start Journey
                  </>
                )}
              </button>
            </div>

            {/* Info Section */}
            <div className="space-y-4">
              <a 
                href={`https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl hover:bg-white/10 transition-colors group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-emerald-500/10 rounded-lg flex items-center justify-center">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  </div>
                  <span className="text-sm text-white/60">View Spreadsheet</span>
                </div>
                <ExternalLink className="w-4 h-4 text-white/20 group-hover:text-white/60 transition-colors" />
              </a>

              <div className="p-4 bg-blue-500/5 border border-blue-500/10 rounded-2xl">
                <p className="text-xs text-blue-400/80 leading-relaxed">
                  <strong>Tip:</strong> Keep this tab open. We've enabled Screen Wake Lock to help prevent the app from pausing when the screen dims.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Error Toast */}
        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, y: 50 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 50 }}
              className="fixed bottom-6 left-6 right-6 p-4 bg-red-500 text-white rounded-2xl shadow-2xl flex items-center gap-3 z-50"
            >
              <AlertCircle className="w-5 h-5 shrink-0" />
              <p className="text-sm font-medium">{error}</p>
              <button 
                onClick={() => setError(null)}
                className="ml-auto text-white/60 hover:text-white"
              >
                <Square className="w-4 h-4 rotate-45" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Background Decorative Elements */}
      <div className="fixed top-0 left-0 w-full h-full pointer-events-none -z-10 overflow-hidden">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-emerald-500/5 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-blue-500/5 blur-[120px] rounded-full" />
      </div>
    </div>
  );
}

function StatBox({ icon, label, value, unit }: { icon: React.ReactNode, label: string, value: number | string, unit: string }) {
  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-1">
      <div className="flex items-center gap-2 text-white/30">
        {icon}
        <span className="text-[10px] uppercase tracking-widest font-medium">{label}</span>
      </div>
      <div className="flex items-baseline gap-1">
        <span className="text-2xl font-bold tracking-tighter">{value}</span>
        <span className="text-[10px] text-white/20 font-mono uppercase">{unit}</span>
      </div>
    </div>
  );
}
