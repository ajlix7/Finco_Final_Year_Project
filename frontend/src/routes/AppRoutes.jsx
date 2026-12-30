import React from "react";
import { Routes, Route } from "react-router-dom";
import { pages } from "./navigation";
import AppLayout from "../layouts/AppLayout";
import Dashboard from "../pages/Dashboard";
import SignIn from "../pages/SignIn";
import Placeholder from "../pages/Placeholder";
import NotFound from "../pages/NotFound";
export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/sign-in" element={<SignIn />} />
      <Route path="/" element={<AppLayout />}>
        <Route index element={<Dashboard />} />
        {pages.slice(1).map(([name]) => (
          <Route
            key={name}
            path={name.toLowerCase()}
            element={<Placeholder name={name} />}
          />
        ))}
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
