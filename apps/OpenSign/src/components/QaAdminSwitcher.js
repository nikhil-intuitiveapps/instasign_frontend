import React, { useState } from "react";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import {
  authErrorMessage,
  readQaAdmin,
  switchableUserTypes,
  switchQaUserType,
  userTypeLabel,
  userTypeValue
} from "../constant/keycloakAuth";

function QaAdminSwitcher() {
  const qa = readQaAdmin();
  const options = switchableUserTypes(qa?.available_user_types);
  const [current, setCurrent] = useState(() => {
    const stored = readQaAdmin();
    const value = userTypeValue(stored?.user_type);
    const allowed = switchableUserTypes(stored?.available_user_types).some(
      (type) => userTypeValue(type) === value
    );
    return allowed ? value : "";
  });
  const [busy, setBusy] = useState(false);

  if (!qa || options.length === 0) return null;

  const handleChange = async (event) => {
    const next = event.target.value;
    if (!next || next === current) return;
    setBusy(true);
    try {
      await switchQaUserType(next);
      setCurrent(next);
      toast.success("Role updated.", { containerId: "qa-admin" });
      window.location.reload();
    } catch (error) {
      toast.error(authErrorMessage(error, "Could not switch role. Please try again."), {
        containerId: "qa-admin"
      });
      setBusy(false);
    }
  };

  return (
    <div className="flex-none flex items-center gap-2 mr-2 text-sm text-base-content">
      <ToastContainer containerId="qa-admin" position="top-right" autoClose={5000} />
      <span className="whitespace-nowrap">Role</span>
      <select
        aria-label="QA admin role"
        className="op-select op-select-bordered op-select-sm focus:outline-none hover:border-base-content text-xs min-w-[8rem]"
        value={current}
        disabled={busy}
        onChange={handleChange}
      >
        <option value="" disabled>
          Select role
        </option>
        {options.map((type) => {
          const value = userTypeValue(type);
          return (
            <option key={type?.id ?? type?.external_id ?? value} value={value}>
              {userTypeLabel(type)}
            </option>
          );
        })}
      </select>
    </div>
  );
}

export default QaAdminSwitcher;
