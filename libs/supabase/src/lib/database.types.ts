export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      conversations: {
        Row: {
          created_at: string | null
          id: string
          objective_id: string
        }
        Insert: {
          created_at?: string | null
          id: string
          objective_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          objective_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_objective_id_fkey"
            columns: ["objective_id"]
            isOneToOne: false
            referencedRelation: "objectives"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string
          id: string
          sender: string
        }
        Insert: {
          content: string
          conversation_id: string
          created_at?: string
          id: string
          sender: string
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          sender?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      objective_collaborations: {
        Row: {
          created_at: string
          objective_id: string
          right: string
          user_id: string
        }
        Insert: {
          created_at?: string
          objective_id: string
          right: string
          user_id: string
        }
        Update: {
          created_at?: string
          objective_id?: string
          right?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "objective_collaborations_objective_id_fkey"
            columns: ["objective_id"]
            isOneToOne: false
            referencedRelation: "objectives"
            referencedColumns: ["id"]
          },
        ]
      }
      objective_invitations: {
        Row: {
          created_at: string
          email: string
          id: string
          objective_id: string
          right: string
        }
        Insert: {
          created_at?: string
          email: string
          id: string
          objective_id: string
          right: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          objective_id?: string
          right?: string
        }
        Relationships: [
          {
            foreignKeyName: "objective_invitations_objective_id_fkey"
            columns: ["objective_id"]
            isOneToOne: false
            referencedRelation: "objectives"
            referencedColumns: ["id"]
          },
        ]
      }
      objectives: {
        Row: {
          created_at: string | null
          description: string | null
          done: boolean
          due_date: string | null
          id: string
          parent_id: string | null
          title: string
          user_id: string
          why: string | null
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          done?: boolean
          due_date?: string | null
          id: string
          parent_id?: string | null
          title: string
          user_id: string
          why?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          done?: boolean
          due_date?: string | null
          id?: string
          parent_id?: string | null
          title?: string
          user_id?: string
          why?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "objectives_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "objectives"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          created_at: string | null
          description: string | null
          done: boolean
          due_date: string | null
          id: string
          importance: number
          objective_id: string
          title: string
          urgency: number
          user_id: string
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          done?: boolean
          due_date?: string | null
          id: string
          importance: number
          objective_id: string
          title: string
          urgency: number
          user_id: string
        }
        Update: {
          created_at?: string | null
          description?: string | null
          done?: boolean
          due_date?: string | null
          id?: string
          importance?: number
          objective_id?: string
          title?: string
          urgency?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_objective_id_fkey"
            columns: ["objective_id"]
            isOneToOne: false
            referencedRelation: "objectives"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_objective_invitation: {
        Args: { p_email: string; p_invitation_id: string; p_user_id: string }
        Returns: {
          created_at: string
          objective_id: string
          right: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "objective_collaborations"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      find_confirmed_account_by_email: {
        Args: { p_email: string }
        Returns: {
          email: string
          email_confirmed: boolean
          id: string
          user_metadata: Json
        }[]
      }
      get_accounts: {
        Args: { p_ids: string[] }
        Returns: {
          email: string
          email_confirmed: boolean
          id: string
          user_metadata: Json
        }[]
      }
      get_objective_subtree: {
        Args: { p_id: string }
        Returns: {
          created_at: string | null
          description: string | null
          done: boolean
          due_date: string | null
          id: string
          parent_id: string | null
          title: string
          user_id: string
          why: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "objectives"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_shared_objectives: {
        Args: { p_user_id: string }
        Returns: {
          created_at: string | null
          description: string | null
          done: boolean
          due_date: string | null
          id: string
          parent_id: string | null
          title: string
          user_id: string
          why: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "objectives"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_shared_tasks: {
        Args: { p_user_id: string }
        Returns: {
          created_at: string | null
          description: string | null
          done: boolean
          due_date: string | null
          id: string
          importance: number
          objective_id: string
          title: string
          urgency: number
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "tasks"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      locate_objective_tree: {
        Args: { p_element_id: string }
        Returns: {
          kind: string
          main_objective_id: string
          main_objective_title: string
          owner_id: string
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const

