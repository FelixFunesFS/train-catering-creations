import { Link, useLocation } from "react-router-dom";
import { ArrowRight, Bell } from "lucide-react";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { Button } from "@/components/ui/button";
import { readAlertDetails } from "../../../supabase/functions/_shared/visitorAlerts";

const linkLabel = (link: string) =>
  link.startsWith("/admin/event/") ? "Open event"
  : link.includes("view=billing") ? "Open Billing"
  : link.includes("panel=changes") ? "Open change requests"
  : "Open in the app";

const sentLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/** What a tapped phone alert said, with the way to its event only when it has one. */
export default function AlertDetails() {
  const { search } = useLocation();
  const alert = readAlertDetails(search);
  const parts = alert.body.split(" \u00b7 ").filter(Boolean);

  return (
    <AdminLayout>
      <div className="mx-auto w-full max-w-xl px-4 py-6 sm:py-10">
        <article className="rounded-lg border bg-card p-5 sm:p-6">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Bell className="h-4 w-4" aria-hidden="true" />
            {alert.sentAt ? `Alert · ${sentLabel(alert.sentAt)}` : "Alert"}
          </p>
          {alert.title ? (
            <>
              <h1 className="mt-3 text-xl font-semibold leading-snug sm:text-2xl">{alert.title}</h1>
              {parts.length > 1 ? (
                <ul className="mt-4 divide-y border-y text-[15px]">
                  {parts.map((part, i) => <li key={i} className="py-2.5">{part}</li>)}
                </ul>
              ) : (
                alert.body && <p className="mt-3 text-[15px] leading-relaxed">{alert.body}</p>
              )}
            </>
          ) : (
            <p className="mt-3 text-[15px]">This alert has no details to show.</p>
          )}
          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            {alert.link && (
              <Button asChild className="min-h-12 sm:min-h-11">
                <Link to={alert.link}>{linkLabel(alert.link)}<ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" /></Link>
              </Button>
            )}
            <Button asChild variant="outline" className="min-h-12 sm:min-h-11">
              <Link to="/admin">Done</Link>
            </Button>
          </div>
        </article>
      </div>
    </AdminLayout>
  );
}
