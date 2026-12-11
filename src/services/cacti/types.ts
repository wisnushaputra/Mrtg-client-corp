export type GraphRange = "daily" | "weekly" | "30d";

export interface CactiGraphItem {
  cactiGraphId: number;
  cactiRawTitle: string;
}

export interface CactiCsvSample {
  timestamp: Date;
  inboundBps: number | null;
  outboundBps: number | null;
}

export type CactiLoginResult =
  | {
      status: "OK";
      cookieHeader: string;
    }
  | {
      status: "INVALID_CREDENTIALS";
      message: string;
    }
  | {
      status: "UPSTREAM_UNAVAILABLE";
      message: string;
      statusCode?: number;
    };

export type CactiGraphsResult =
  | {
      status: "OK";
      graphs: CactiGraphItem[];
    }
  | {
      status: "SESSION_EXPIRED";
    }
  | {
      status: "UPSTREAM_UNAVAILABLE";
      message: string;
      statusCode?: number;
    };

export type CactiBinaryResult =
  | {
      status: "OK";
      contentType: string;
      data: Uint8Array;
    }
  | {
      status: "SESSION_EXPIRED";
    }
  | {
      status: "UPSTREAM_UNAVAILABLE";
      message: string;
      statusCode?: number;
    };

export type CactiCsvResult =
  | {
      status: "OK";
      csv: string;
      samples: CactiCsvSample[];
    }
  | {
      status: "SESSION_EXPIRED";
    }
  | {
      status: "UPSTREAM_UNAVAILABLE";
      message: string;
      statusCode?: number;
    };

export interface CactiHealthResult {
  reachable: boolean;
  statusCode: number | null;
  latencyMs: number;
  baseUrl: string;
  error?: string;
}

export interface FetchGraphImageOptions {
  nowSeconds?: number;
  rraMapJson?: string;
  graphWidth?: number;
  graphHeight?: number;
}

export interface FetchGraphCsvOptions {
  nowSeconds?: number;
  rraId?: number;
}

export interface CactiClientOptions {
  baseUrl?: string;
  rraMapJson?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export interface CactiClient {
  login(username: string, password: string): Promise<CactiLoginResult>;
  fetchAllowedGraphs(cookieHeader: string): Promise<CactiGraphsResult>;
  fetchGraphImage(
    cookieHeader: string,
    cactiGraphId: number,
    range: GraphRange,
    options?: FetchGraphImageOptions
  ): Promise<CactiBinaryResult>;
  fetchGraphCsv(
    cookieHeader: string,
    cactiGraphId: number,
    windowSeconds?: number,
    options?: FetchGraphCsvOptions
  ): Promise<CactiCsvResult>;
  checkHealth(): Promise<CactiHealthResult>;
}
