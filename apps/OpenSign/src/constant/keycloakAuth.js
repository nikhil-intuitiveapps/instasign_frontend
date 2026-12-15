import axios from "axios";
import Parse from "parse";
import i18n from "../i18n";
import { appInfo, serverUrl_fn } from "./appinfo";
import { showTenant } from "../redux/reducers/ShowTenant";

const QA_ADMIN = "qa_admin";

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

export function getKeycloakEnv() {
  const authority = (
    process.env.REACT_APP_KEYCLOAK_AUTHORITY ||
    process.env.VITE_KEYCLOAK_AUTHORITY ||
    ""
  ).replace(/\/$/, "");
  const clientId =
    process.env.REACT_APP_KEYCLOAK_CLIENT_ID ||
    process.env.VITE_KEYCLOAK_CLIENT_ID ||
    "";
  const redirectUri =
    process.env.REACT_APP_KEYCLOAK_REDIRECT_URI ||
    process.env.VITE_KEYCLOAK_REDIRECT_URI ||
    "";
  const scope =
    process.env.REACT_APP_KEYCLOAK_SCOPE ||
    process.env.VITE_KEYCLOAK_SCOPE ||
    "openid email profile";
  return { authority, clientId, redirectUri, scope };
}

export function authErrorMessage(error, fallback) {
  const status = error?.response?.status || error?.status;
  const data = error?.response?.data;
  const serverMsg =
    (typeof data?.message === "string" && data.message) ||
    (typeof data?.detail === "string" && data.detail) ||
    (typeof data?.error_description === "string" && data.error_description) ||
    (typeof data?.error === "string" && data.error) ||
    "";
  if (status === 503) return serverMsg || "Keycloak is not configured.";
  if (status === 401) {
    return serverMsg || "Your session is not authorized. Please sign in again.";
  }
  if (status === 403) {
    return serverMsg || "You do not have permission to do that.";
  }
  if (serverMsg) return serverMsg;
  if (typeof error?.message === "string" && error.message) return error.message;
  return fallback || "Something went wrong. Please try again.";
}

function generateRandomString() {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Array.from(array, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function generateCodeChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", data);
  let binary = "";
  new Uint8Array(digest).forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

export async function startKeycloakLogin() {
  const { authority, clientId, redirectUri, scope } = getKeycloakEnv();
  if (!authority || !clientId || !redirectUri) {
    throw new Error("SSO is not configured.");
  }
  const codeVerifier = generateRandomString();
  const state = generateRandomString();
  const codeChallenge = await generateCodeChallenge(codeVerifier);
  sessionStorage.setItem("pkce_code_verifier", codeVerifier);
  sessionStorage.setItem("oauth_state", state);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256"
  });
  window.location.href = `${authority}/protocol/openid-connect/auth?${params}`;
}

export function keycloakCallbackPath() {
  const path = window.location.pathname.replace(/\/$/, "");
  if (path.endsWith("/app/login")) return "/app/keycloak/callback";
  return "/keycloak/callback";
}

export function loginPath() {
  return window.location.pathname.includes("/app/") ? "/app/login" : "/login";
}

function hasAuthFields(item) {
  return Boolean(
    item &&
      typeof item === "object" &&
      !Array.isArray(item) &&
      (item.sessionToken ||
        item.parse?.sessionToken ||
        item.access_token ||
        item.access ||
        item.is_qa_admin !== undefined ||
        item.user_type ||
        item.available_user_types ||
        item.permissions ||
        item.permission)
  );
}

export function unwrapAuthPayload(body) {
  if (!body || typeof body !== "object") return {};
  const layers = [body?.data?.data, body?.data, body];
  for (const layer of layers) {
    if (hasAuthFields(layer)) return layer;
  }
  if (body.data && typeof body.data === "object" && !Array.isArray(body.data)) {
    return body.data;
  }
  return body;
}

export function userTypeValue(type) {
  if (type == null) return "";
  if (typeof type === "string" || typeof type === "number") return String(type);
  if (type.name) return String(type.name);
  if (type.external_id != null && type.external_id !== "") {
    return String(type.external_id);
  }
  if (type.value != null && type.value !== "") return String(type.value);
  if (type.id != null) return String(type.id);
  return "";
}

export function userTypeLabel(type) {
  if (type == null) return "";
  if (typeof type === "string" || typeof type === "number") return String(type);
  return type.name || type.external_id || type.value || (type.id != null ? String(type.id) : "");
}

export function isQaAdminType(type) {
  const fields = [
    typeof type === "string" || typeof type === "number" ? type : "",
    type?.name,
    type?.external_id,
    type?.value,
    type?.id
  ];
  return fields.some((value) => String(value || "").toLowerCase() === QA_ADMIN);
}

export function switchableUserTypes(types) {
  if (!Array.isArray(types)) return [];
  return types.filter((type) => userTypeValue(type) && !isQaAdminType(type));
}

export function clearQaAdmin() {
  localStorage.removeItem("qaAdmin");
}

function persistTokens(payload) {
  const access = payload.access_token || payload.access;
  const refresh = payload.refresh_token || payload.refresh;
  if (access) localStorage.setItem("django", access);
  if (refresh) localStorage.setItem("djangoRefresh", refresh);
}

export function persistKeycloakAuth(payload) {
  persistTokens(payload);
  const available = Array.isArray(payload.available_user_types)
    ? payload.available_user_types
    : [];
  const hasPermissions = Object.prototype.hasOwnProperty.call(payload, "permissions")
    || Object.prototype.hasOwnProperty.call(payload, "permission");
  const permissions = payload.permissions ?? payload.permission;
  const isQaAdmin = payload.is_qa_admin === true;
  const existing = readJson("djangoUser") || {};
  const djangoUser = {
    ...existing,
    is_qa_admin: isQaAdmin,
    available_user_types: available
  };
  if (payload.user_type != null) djangoUser.user_type = payload.user_type;
  if (hasPermissions) djangoUser.permissions = permissions;
  if (payload.email) djangoUser.email = payload.email;
  if (payload.id != null) djangoUser.id = payload.id;
  localStorage.setItem("djangoUser", JSON.stringify(djangoUser));
  if (isQaAdmin) {
    const qa = {
      is_qa_admin: true,
      available_user_types: available,
      user_type: payload.user_type || ""
    };
    if (hasPermissions) qa.permissions = permissions;
    localStorage.setItem("qaAdmin", JSON.stringify(qa));
  } else {
    clearQaAdmin();
  }
}

export function readQaAdmin() {
  const qa = readJson("qaAdmin");
  if (!qa || qa.is_qa_admin !== true) return null;
  return qa;
}

export function mergeQaAdminIntoUser(userData) {
  const qa = readQaAdmin();
  if (!userData || typeof userData !== "object") return userData;
  if (userData.is_qa_admin === false) {
    clearQaAdmin();
    return userData;
  }
  if (!qa) return userData;
  const available =
    Array.isArray(userData.available_user_types) && userData.available_user_types.length
      ? userData.available_user_types
      : qa.available_user_types || [];
  const merged = {
    ...userData,
    is_qa_admin: true,
    available_user_types: available,
    user_type: qa.user_type || userData.user_type
  };
  if (qa.permissions !== undefined) merged.permissions = qa.permissions;
  const nextQa = {
    is_qa_admin: true,
    available_user_types: available,
    user_type: merged.user_type || ""
  };
  if (merged.permissions !== undefined) nextQa.permissions = merged.permissions;
  localStorage.setItem("qaAdmin", JSON.stringify(nextQa));
  return merged;
}

export function applySwitchedUser(payload, selectedType) {
  const qa = readQaAdmin() || { is_qa_admin: true, available_user_types: [] };
  const djangoUser = readJson("djangoUser") || {};
  const nextType =
    (payload.user_type != null && userTypeValue(payload.user_type)) || selectedType || "";
  const permissions = payload.permissions ?? payload.permission;
  if (nextType) {
    qa.user_type = nextType;
    djangoUser.user_type = nextType;
  }
  if (permissions != null) {
    qa.permissions = permissions;
    djangoUser.permissions = permissions;
  }
  if (Array.isArray(payload.available_user_types)) {
    qa.available_user_types = payload.available_user_types;
    djangoUser.available_user_types = payload.available_user_types;
  }
  persistTokens(payload);
  if (payload.is_qa_admin === false) {
    clearQaAdmin();
    djangoUser.is_qa_admin = false;
  } else {
    qa.is_qa_admin = true;
    djangoUser.is_qa_admin = true;
    djangoUser.available_user_types = qa.available_user_types;
    localStorage.setItem("qaAdmin", JSON.stringify(qa));
  }
  localStorage.setItem("djangoUser", JSON.stringify(djangoUser));
  return payload.sessionToken || payload.parse?.sessionToken || "";
}

export async function exchangeKeycloakCode({ code, state }) {
  const storedState = sessionStorage.getItem("oauth_state");
  const codeVerifier = sessionStorage.getItem("pkce_code_verifier");
  if (!code || state !== storedState || !codeVerifier) {
    throw new Error("SSO login failed. Invalid state. Please try again.");
  }
  sessionStorage.removeItem("oauth_state");
  sessionStorage.removeItem("pkce_code_verifier");

  const { authority, clientId, redirectUri } = getKeycloakEnv();
  if (!authority || !clientId || !redirectUri) {
    throw new Error("SSO is not configured.");
  }
  const djangoUrl = process.env.REACT_APP_DJANGO_URL;
  if (!djangoUrl) {
    throw new Error("SSO is not configured.");
  }

  const tokenRes = await fetch(`${authority}/protocol/openid-connect/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      redirect_uri: redirectUri,
      code,
      code_verifier: codeVerifier
    })
  });
  if (!tokenRes.ok) {
    let body = {};
    try {
      body = await tokenRes.json();
    } catch (error) {
      body = {};
    }
    const exchangeError = new Error(
      authErrorMessage(
        { status: tokenRes.status, response: { status: tokenRes.status, data: body } },
        "SSO login failed. Please try again."
      )
    );
    exchangeError.status = tokenRes.status;
    throw exchangeError;
  }
  const tokenJson = await tokenRes.json();
  if (tokenJson.id_token) {
    localStorage.setItem("keycloak_id_token", tokenJson.id_token);
  }
  if (!tokenJson.access_token) {
    throw new Error("SSO login failed. Please try again.");
  }

  try {
    const response = await axios.post(
      `${djangoUrl}/base/api/v1/authenticate/keycloak/`,
      { token: tokenJson.access_token },
      { headers: { "Content-Type": "application/json" } }
    );
    return unwrapAuthPayload(response.data);
  } catch (error) {
    const wrapped = new Error(
      authErrorMessage(error, "SSO login failed. Please try again.")
    );
    wrapped.status = error?.response?.status;
    throw wrapped;
  }
}

async function logoutParse() {
  try {
    await Parse.User.logOut();
  } catch (error) {
    console.log("Err while logging out", error);
  }
}

export async function continueWithParseSession(sessionToken, { dispatch, from } = {}) {
  const baseUrl = localStorage.getItem("baseUrl") || `${serverUrl_fn()}/`;
  const parseAppId =
    localStorage.getItem("parseAppId") || process.env.REACT_APP_APPID || "opensign";
  const res = await axios.get(`${baseUrl}users/me`, {
    headers: {
      "X-Parse-Session-Token": sessionToken,
      "X-Parse-Application-Id": parseAppId
    }
  });
  await Parse.User.become(sessionToken);
  localStorage.setItem("accesstoken", sessionToken);
  const user = res.data || {};
  localStorage.setItem("UserInformation", JSON.stringify(user));
  if (user.email) localStorage.setItem("userEmail", user.email);
  localStorage.setItem("scriptId", true);
  localStorage.setItem("profileImg", user.ProfilePic || "");

  const extUser = await Parse.Cloud.run("getUserDetails");
  if (!extUser) {
    await logoutParse();
    localStorage.removeItem("accesstoken");
    throw new Error("User not found");
  }
  const IsDisabled = extUser?.get?.("IsDisabled") || false;
  if (IsDisabled) {
    await logoutParse();
    localStorage.removeItem("accesstoken");
    throw new Error("You don't have access, please contact the admin.");
  }
  const userRole = extUser?.get?.("UserRole");
  const menu = userRole && appInfo.settings.find((item) => item.role === userRole);
  if (!menu) {
    await logoutParse();
    localStorage.removeItem("accesstoken");
    throw new Error("Role not found.");
  }
  const role = String(userRole).replace("contracts_", "");
  localStorage.setItem("_user_role", role);
  const checkLanguage = extUser?.get?.("Language");
  if (checkLanguage) i18n.changeLanguage(checkLanguage);
  localStorage.setItem("Extand_Class", JSON.stringify([extUser]));
  const extInfo = JSON.parse(JSON.stringify(extUser));
  if (extInfo.Email) localStorage.setItem("userEmail", extInfo.Email);
  if (extInfo.Name) localStorage.setItem("username", extInfo.Name);
  if (extInfo?.TenantId) {
    const tenant = {
      Id: extInfo?.TenantId?.objectId || "",
      Name: extInfo?.TenantId?.TenantName || ""
    };
    localStorage.setItem("TenantId", tenant.Id);
    if (dispatch) dispatch(showTenant(tenant.Name));
    localStorage.setItem("TenantName", tenant.Name);
  }
  localStorage.setItem("PageLanding", menu.pageId);
  localStorage.setItem("defaultmenuid", menu.menuId);
  localStorage.setItem("pageType", menu.pageType);
  return from || `/${menu.pageType}/${menu.pageId}`;
}

export async function switchQaUserType(userType) {
  if (!userType || String(userType).toLowerCase() === QA_ADMIN) {
    const error = new Error("You cannot switch to QA Admin.");
    error.status = 403;
    throw error;
  }
  const djangoUrl = process.env.REACT_APP_DJANGO_URL;
  const token = localStorage.getItem("django");
  if (!djangoUrl || !token) {
    const error = new Error("Your session is not authorized. Please sign in again.");
    error.status = 401;
    throw error;
  }
  try {
    const response = await axios.post(
      `${djangoUrl}/base/api/v1/switch/user/type/`,
      { user_type: userType },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        }
      }
    );
    const payload = unwrapAuthPayload(response.data);
    const sessionToken = applySwitchedUser(payload, userType);
    if (sessionToken) {
      await Parse.User.become(sessionToken);
      localStorage.setItem("accesstoken", sessionToken);
    }
    return payload;
  } catch (error) {
    if (error?.response) {
      const wrapped = new Error(
        authErrorMessage(error, "Could not switch role. Please try again.")
      );
      wrapped.status = error.response.status;
      throw wrapped;
    }
    throw error;
  }
}
