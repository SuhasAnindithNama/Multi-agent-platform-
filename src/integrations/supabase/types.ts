export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      chunks: {
        Row: {
          char_end: number
          char_start: number
          document_id: string
          embedding: string
          id: string
          ordinal: number
          text: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          char_end: number
          char_start: number
          document_id: string
          embedding: string
          id?: string
          ordinal: number
          text: string
          user_id?: string
        }
        Update: {
          char_end?: number
          char_start?: number
          document_id?: string
          embedding?: string
          id?: string
          ordinal?: number
          text?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chunks_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      claim_checks: {
        Row: {
          attempt: number
          chunk_id: string | null
          claim: string
          claim_index: number
          id: string
          reason: string | null
          run_id: string
          user_id: string
          verdict: string
        }
        ComputedFields: never
        Insert: {
          attempt?: number
          chunk_id?: string | null
          claim: string
          claim_index: number
          id?: string
          reason?: string | null
          run_id: string
          user_id?: string
          verdict: string
        }
        Update: {
          attempt?: number
          chunk_id?: string | null
          claim?: string
          claim_index?: number
          id?: string
          reason?: string | null
          run_id?: string
          user_id?: string
          verdict?: string
        }
        Relationships: [
          {
            foreignKeyName: "claim_checks_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "runs"
            referencedColumns: ["id"]
          },
        ]
      }
      documents: {
        Row: {
          chunk_count: number
          created_at: string
          id: string
          name: string
          sha256: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chunk_count?: number
          created_at?: string
          id?: string
          name: string
          sha256: string
          user_id?: string
        }
        Update: {
          chunk_count?: number
          created_at?: string
          id?: string
          name?: string
          sha256?: string
          user_id?: string
        }
        Relationships: []
      }
      run_steps: {
        Row: {
          agent: string
          created_at: string
          error: string | null
          id: string
          input: Json | null
          latency_ms: number
          output: Json | null
          run_id: string
          tokens_in: number | null
          tokens_out: number | null
          user_id: string
          workflow: string
        }
        ComputedFields: never
        Insert: {
          agent: string
          created_at?: string
          error?: string | null
          id?: string
          input?: Json | null
          latency_ms?: number
          output?: Json | null
          run_id: string
          tokens_in?: number | null
          tokens_out?: number | null
          user_id?: string
          workflow?: string
        }
        Update: {
          agent?: string
          created_at?: string
          error?: string | null
          id?: string
          input?: Json | null
          latency_ms?: number
          output?: Json | null
          run_id?: string
          tokens_in?: number | null
          tokens_out?: number | null
          user_id?: string
          workflow?: string
        }
        Relationships: [
          {
            foreignKeyName: "run_steps_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "runs"
            referencedColumns: ["id"]
          },
        ]
      }
      runs: {
        Row: {
          answer: Json | null
          finished_at: string | null
          id: string
          model: string | null
          provider: string | null
          question: string
          reason: string | null
          started_at: string
          status: string
          user_id: string
          workflow: string
        }
        ComputedFields: never
        Insert: {
          answer?: Json | null
          finished_at?: string | null
          id?: string
          model?: string | null
          provider?: string | null
          question: string
          reason?: string | null
          started_at?: string
          status?: string
          user_id?: string
          workflow?: string
        }
        Update: {
          answer?: Json | null
          finished_at?: string | null
          id?: string
          model?: string | null
          provider?: string | null
          question?: string
          reason?: string | null
          started_at?: string
          status?: string
          user_id?: string
          workflow?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      match_chunks: {
        Args: { match_count?: number; query_embedding: string }
        Returns: {
          distance: number
          document_id: string
          document_name: string
          id: string
          text: string
        }[]
      }
      match_chunks_for: {
        Args: { match_count?: number; owner: string; query_embedding: string }
        Returns: {
          distance: number
          document_id: string
          document_name: string
          id: string
          text: string
        }[]
      }
      match_chunks_scoped: {
        Args: {
          doc?: string
          match_count?: number
          owner: string
          query_embedding: string
        }
        Returns: {
          distance: number
          document_id: string
          document_name: string
          id: string
          text: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
