import { useInfiniteQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { sanitizePostgrestSearch } from "@/lib/security";
import { type Repuesto } from "@/types/database";

const fetchRepuestos = async (pageParam: number, query: string): Promise<Repuesto[]> => {
  const supabase = createClient();
  const perPage = 16;
  const from = pageParam * perPage;
  const to = from + perPage - 1;
  const safeQuery = sanitizePostgrestSearch(query);

  let dbQuery = supabase
    .from("repuestos")
    .select("*")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .range(from, to);

  if (safeQuery) {
    dbQuery = dbQuery.or(`nombre_repuesto.ilike.%${safeQuery}%,marca_repuesto.ilike.%${safeQuery}%`);
  }

  const { data, error } = await dbQuery;

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []) as Repuesto[];
};

export const useRepuestos = (initialData: Repuesto[], query: string) => {
  return useInfiniteQuery({
    queryKey: ["repuestos", query],
    queryFn: ({ pageParam = 1 }) => fetchRepuestos(pageParam, query),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) => {
      return lastPage.length === 16 ? allPages.length : undefined;
    },
    initialData: {
      pages: [initialData],
      pageParams: [0],
    },
    staleTime: 1000 * 60 * 5,
  });
};
