import axios from 'axios';

const api = axios.create({
  baseURL: process.env.REACT_APP_API_URL || 'http://localhost:5005/api/v1',
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

// Request interceptor — attach JWT token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor — handle errors globally
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response) {
      const { status } = error.response;
      const requestUrl = String((error.config && error.config.url) || '');

      const alreadyOn = (path) => window.location.pathname === path;

      // Sign-in and registration endpoints answer "wrong password" / "account
      // exists" with 401/403/409 ON PURPOSE. The sign-in screen has to render
      // that message to the person who typed it.
      //
      // Without this exemption the interceptor treated those responses as an
      // expired session: it cleared the (absent) session and hard-navigated to
      // /login. A woman who mistyped her password was therefore thrown out of
      // the safety product and into the staff product chooser, with her actual
      // error never displayed. A failed sign-in must never move her.
      const isAuthEntryRequest =
        /\/auth\/(women-safety\/)?(login|register|firebase-login)/.test(requestUrl) ||
        /\/auth\/women-safety\//.test(requestUrl) ||
        /\/auth\/(forgot|reset)/.test(requestUrl);

      if (status === 401 && !isAuthEntryRequest) {
        // A woman whose session has genuinely expired must land back in the
        // safety product, never in front of the staff sign-in. Her role is still
        // readable at this point because the session is cleared below.
        let isWoman = false;
        try {
          isWoman = JSON.parse(localStorage.getItem('user') || '{}').role === 'WOMEN_USER';
        } catch (e) {
          isWoman = false;
        }

        const signInPath = isWoman ? '/women-safety/login' : '/login';

        localStorage.removeItem('token');
        localStorage.removeItem('user');
        if (!alreadyOn(signInPath)) {
          window.location.href = signInPath;
        }
      }

      if (status === 403) {
        if (
          !isAuthEntryRequest &&
          !alreadyOn('/forbidden') &&
          !alreadyOn('/login') &&
          !alreadyOn('/internal-login')
        ) {
          window.location.href = '/forbidden';
        }
      }
    }

    return Promise.reject(error);
  }
);

export default api;
