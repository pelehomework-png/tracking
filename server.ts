import express from "express";
import { createServer as createViteServer } from "vite";
import { google } from "googleapis";
import cookieSession from "cookie-session";
import dotenv from "dotenv";

dotenv.config();

declare global {
  namespace Express {
    interface Request {
      session: {
        tokens?: any;
      } | null;
    }
  }
}

const app = express();
const PORT = 3000;

// Trust proxy is required for secure cookies to work behind the AI Studio proxy
app.set("trust proxy", 1);

app.use(express.json());
app.use(
  cookieSession({
    name: "travel_tracker_session",
    keys: [process.env.SESSION_SECRET || "travel-tracker-secret-key-default"],
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    secure: true,
    sameSite: "none",
    httpOnly: true,
  })
);

const getOAuth2Client = () => {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    `${process.env.APP_URL?.replace(/\/$/, "")}/api/auth/callback`
  );
};

// Google OAuth Routes
app.get("/api/auth/google", (req, res) => {
  const client = getOAuth2Client();
  const url = client.generateAuthUrl({
    access_type: "offline",
    scope: ["https://www.googleapis.com/auth/spreadsheets"],
    prompt: "consent",
  });
  res.json({ url });
});

app.get("/api/auth/callback", async (req, res) => {
  const { code } = req.query;
  try {
    const client = getOAuth2Client();
    const { tokens } = await client.getToken(code as string);
    req.session!.tokens = tokens;
    res.send(`
      <html>
        <body>
          <script>
            if (window.opener) {
              window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS' }, '*');
              window.close();
            } else {
              window.location.href = '/';
            }
          </script>
          <p>Authentication successful. You can close this window.</p>
        </body>
      </html>
    `);
  } catch (error) {
    console.error("Error exchanging code for tokens:", error);
    res.status(500).send("Authentication failed");
  }
});

app.get("/api/auth/status", (req, res) => {
  const isAuthenticated = !!(req.session && req.session.tokens);
  res.json({ isAuthenticated });
});

app.post("/api/auth/logout", (req, res) => {
  req.session = null;
  res.json({ success: true });
});

// Tracking API
app.post("/api/track", async (req, res) => {
  if (!req.session || !req.session.tokens) {
    return res.status(401).json({ error: "Session expired. Please login again." });
  }

  const { spreadsheetId, data } = req.body;
  const { latitude, longitude, speed, altitude, timestamp } = data;

  try {
    const client = getOAuth2Client();
    client.setCredentials(req.session.tokens);

    // Handle token refresh automatically
    client.on('tokens', (newTokens) => {
      if (req.session) {
        // Merge new tokens with existing ones and re-assign to trigger cookie update
        const updatedTokens = { ...req.session.tokens, ...newTokens };
        // Remove large/unnecessary fields to keep cookie size small
        if (updatedTokens.id_token) delete updatedTokens.id_token;
        req.session.tokens = updatedTokens;
      }
    });

    const sheets = google.sheets({ version: "v4", auth: client });

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "Sheet1!A:E",
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [[timestamp, latitude, longitude, speed, altitude]],
      },
    });

    res.json({ success: true });
  } catch (error: any) {
    console.error("Error appending to sheet:", error);
    
    // Check for specific Google Auth errors
    const isAuthError = error.code === 401 || 
                       error.message?.includes('invalid_grant') || 
                       error.message?.includes('No access, refresh token or API key is set');

    if (isAuthError) {
      req.session = null;
      return res.status(401).json({ error: "Session expired. Please login again." });
    }
    
    res.status(500).json({ error: `Failed to save data: ${error.message || 'Unknown error'}` });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static("dist"));
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
