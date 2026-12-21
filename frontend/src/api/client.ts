import axios from "axios";
import { APP_ROUTES } from "../shared/constants/routes";
import { authSessionStorage } from "../shared/utils/storage";

const apiBaseUrl = import.meta.env.DEV ? "" : import.meta.env.VITE_API_BASE_URL;

export const apiClient = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    "Content-Type": "application/json",
  },
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem("kidsrap.access_token");

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      const url = error.config?.url ?? "";
      // MED-SAAS-013: un 401 de la /auth/login (parolă greșită) nu înseamnă sesiune pierdută —
      // nu ștergem nimic și nu redirecționăm. La restul apelurilor, sesiunea chiar a expirat.
      if (!url.includes("/auth/login")) {
        authSessionStorage.clear();
        localStorage.removeItem("kidsrap.access_token");
        localStorage.removeItem("medreminder.superadmin.return_session");

        if (window.location.pathname !== APP_ROUTES.login) {
          window.location.replace(APP_ROUTES.login);
        }
      }
    }

    return Promise.reject(error);
  },
);
