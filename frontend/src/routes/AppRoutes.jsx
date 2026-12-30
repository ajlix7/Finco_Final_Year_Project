import Claims from "../pages/Claims";
import Approval from "../pages/Approval";
import React from "react";
import { Routes, Route, Link } from "react-router-dom";
import { pages } from "./navigation";
import AppLayout from "../layouts/AppLayout";
import Dashboard from "../pages/Dashboard";
import SignIn from "../pages/SignIn";
import Placeholder from "../pages/Placeholder";
import NotFound from "../pages/NotFound";
const UiKit = React.lazy(() => import("../pages/UiKit"));
export default function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/ui-kit"
        element={
          <React.Suspense fallback={<p>Opening UI kit…</p>}>
            <UiKit />
          </React.Suspense>
        }
      />{" "}
      <Route path="/sign-in" element={<SignIn />} />
      <Route path="/" element={<AppLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="claims" element={<Claims />} />
        <Route path="approvals" element={<Approval />} />
        {pages
          .slice(1)
          .filter(([name]) => !["Claims", "Approvals"].includes(name))
          .map(([name]) => (
            <Route
              key={name}
              path={name.toLowerCase()}
              element={<Placeholder name={name} />}
            />
          ))}
        <Route
          path="my-claims"
          element={
            <>
              <h1>My claims</h1>
              <p>No personal claims in this preview.</p>
              <Link to="/claims">New claim</Link>
            </>
          }
        />
        <Route
          path="alerts"
          element={
            <>
              <h1>Alerts</h1>
              <ul>
                <li>
                  <Link to="/approvals">Review CLM-0142</Link>
                </li>
                <li>Sales budget at 92%</li>
                <li>Two approvals waiting over three days</li>
              </ul>
            </>
          }
        />
        <Route
          path="pending"
          element={
            <>
              <h1>Pending approvals</h1>
              <Link to="/approvals">CLM-0142 &middot; Vendor B Logistics</Link>
            </>
          }
        />
        <Route
          path="approval-queue"
          element={
            <>
              <h1>Approvals</h1>
              <Link to="/pending">Pending (7)</Link>
            </>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
