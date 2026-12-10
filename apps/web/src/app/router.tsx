import { createBrowserRouter } from "react-router";
import { HomePage } from "../features/home/home-page";
import { RouteError } from "./route-error";

export const router = createBrowserRouter([
  {
    path: "/",
    errorElement: <RouteError />,
    children: [{ index: true, element: <HomePage /> }],
  },
]);
