import { useQuery } from "@tanstack/react-query";
import { listVoiceRequests } from "./voice-requests.api";

export const useNewVoiceRequestsCount = (): number => {
  const query = useQuery({
    queryKey: ["voice-requests-new-count"],
    queryFn: async () => listVoiceRequests({ page: 1, page_size: 1, status: "nou" }),
    // MED-CALLS-003: badge-ul cu cereri care asteapta actiune se improspateaza singur,
    // ca receptia sa vada imediat o cerere noua venita din apel.
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

  return query.data?.new_count ?? 0;
};
