import React, { useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router";
import { ToastContainer, toast } from "react-toastify";
import Loader from "../primitives/Loader";
import {
  authErrorMessage,
  continueWithParseSession,
  exchangeKeycloakCode,
  loginPath,
  persistKeycloakAuth
} from "../constant/keycloakAuth";

function KeycloakCallback() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const startedRef = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (startedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    const oauthError = params.get("error");
    const lockKey = code ? `kc_code_${code}` : "";
    if (lockKey && sessionStorage.getItem(lockKey)) return;
    if (lockKey) sessionStorage.setItem(lockKey, "1");
    startedRef.current = true;

    const finish = async () => {
      if (oauthError || !code) {
        const message = oauthError
          ? `SSO error: ${params.get("error_description") || oauthError}`
          : "SSO login failed. Please try again.";
        setError(message);
        toast.error(message);
        return;
      }
      try {
        const payload = await exchangeKeycloakCode({ code, state });
        const sessionToken = payload.sessionToken || payload.parse?.sessionToken;
        if (!sessionToken) {
          throw new Error("SSO login did not return an app session.");
        }
        if (!payload.access_token && !payload.access) {
          throw new Error("SSO login did not return a credit session.");
        }
        persistKeycloakAuth(payload);
        const redirectUrl = await continueWithParseSession(sessionToken, { dispatch });
        toast.success("Login successful!");
        setTimeout(() => navigate(redirectUrl, { replace: true }), 500);
      } catch (callbackError) {
        localStorage.removeItem("django");
        localStorage.removeItem("djangoRefresh");
        localStorage.removeItem("qaAdmin");
        localStorage.removeItem("accesstoken");
        const message = authErrorMessage(
          callbackError,
          "SSO login failed. Please try again."
        );
        setError(message);
        toast.error(message);
        if (lockKey) sessionStorage.removeItem(lockKey);
      }
    };
    finish();
  }, [dispatch, navigate]);

  if (error) {
    return (
      <div className="h-screen flex flex-col justify-center items-center gap-4 p-4 bg-white">
        <ToastContainer position="top-right" autoClose={5000} />
        <p className="text-red-600 text-center max-w-md">{error}</p>
        <button
          type="button"
          className="bg-blue-600 text-white font-bold py-2 px-4 rounded-md"
          onClick={() => navigate(loginPath(), { replace: true })}
        >
          Back to login
        </button>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col justify-center items-center bg-white">
      <ToastContainer position="top-right" autoClose={5000} />
      <Loader />
      <p className="mt-4 text-gray-600">Completing SSO sign in...</p>
    </div>
  );
}

export default KeycloakCallback;
