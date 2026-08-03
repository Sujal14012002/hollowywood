// Centralized API base URL.
// BUG FIX: previously this URL was hardcoded in 4 different places in
// App.js, which made it easy to update one and forget the others.
// You can override this at build time with REACT_APP_API_URL in a .env
// file placed at client-fe/.env (see client-fe/.env.example).
export const API_BASE_URL =
  process.env.REACT_APP_API_URL || "https://project-movie-b8ov.onrender.com";
