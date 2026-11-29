import { redirect } from "next/navigation";

export default function SyllabusRedirectPage() {
  redirect("/progress?tab=syllabus");
}
