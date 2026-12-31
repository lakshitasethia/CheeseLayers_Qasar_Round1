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
      appeals: {
        Row: {
          college_id: string
          comment: string | null
          created_at: string
          decision_id: string
          id: string
          reason: string
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["approval_status"]
          student_id: string
        }
        ComputedFields: never
        Insert: {
          college_id: string
          comment?: string | null
          created_at?: string
          decision_id: string
          id?: string
          reason: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["approval_status"]
          student_id: string
        }
        Update: {
          college_id?: string
          comment?: string | null
          created_at?: string
          decision_id?: string
          id?: string
          reason?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["approval_status"]
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "appeals_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appeals_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "appeals_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "eligibility_decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appeals_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appeals_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      applications: {
        Row: {
          college_id: string
          created_at: string
          drive_id: string
          id: string
          resume_url: string | null
          stage: Database["public"]["Enums"]["app_stage"]
          stage_history: NonNullable<Json>
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          college_id: string
          created_at?: string
          drive_id: string
          id?: string
          resume_url?: string | null
          stage?: Database["public"]["Enums"]["app_stage"]
          stage_history?: NonNullable<Json>
          student_id: string
          updated_at?: string
        }
        Update: {
          college_id?: string
          created_at?: string
          drive_id?: string
          id?: string
          resume_url?: string | null
          stage?: Database["public"]["Enums"]["app_stage"]
          stage_history?: NonNullable<Json>
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "applications_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "applications_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "applications_drive_id_fkey"
            columns: ["drive_id"]
            isOneToOne: false
            referencedRelation: "drives"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "applications_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      approvals: {
        Row: {
          college_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          note: string | null
          payload: Json | null
          payload_override: Json | null
          proposed_by: string | null
          status: Database["public"]["Enums"]["approval_status"]
          type: string
        }
        ComputedFields: never
        Insert: {
          college_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          payload?: Json | null
          payload_override?: Json | null
          proposed_by?: string | null
          status?: Database["public"]["Enums"]["approval_status"]
          type: string
        }
        Update: {
          college_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          payload?: Json | null
          payload_override?: Json | null
          proposed_by?: string | null
          status?: Database["public"]["Enums"]["approval_status"]
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "approvals_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approvals_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "approvals_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_type: string
          college_id: string | null
          created_at: string
          entity: string
          entity_id: string | null
          hash: string | null
          id: number
          payload: Json | null
          prev_hash: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_type: string
          college_id?: string | null
          created_at?: string
          entity: string
          entity_id?: string | null
          hash?: string | null
          id?: number
          payload?: Json | null
          prev_hash?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_type?: string
          college_id?: string | null
          created_at?: string
          entity?: string
          entity_id?: string | null
          hash?: string | null
          id?: number
          payload?: Json | null
          prev_hash?: string | null
        }
        Relationships: []
      }
      colleges: {
        Row: {
          code: string
          created_at: string
          email_domains: string[]
          id: string
          invite_code: string | null
          name: string
          tier: number | null
          university_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          email_domains?: string[]
          id?: string
          invite_code?: string | null
          name: string
          tier?: number | null
          university_id: string
        }
        Update: {
          code?: string
          created_at?: string
          email_domains?: string[]
          id?: string
          invite_code?: string | null
          name?: string
          tier?: number | null
          university_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "colleges_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "universities"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          college_id: string
          contact_email: string | null
          contact_name: string | null
          created_at: string
          history: Json | null
          id: string
          name: string
          sector: string | null
        }
        ComputedFields: never
        Insert: {
          college_id: string
          contact_email?: string | null
          contact_name?: string | null
          created_at?: string
          history?: Json | null
          id?: string
          name: string
          sector?: string | null
        }
        Update: {
          college_id?: string
          contact_email?: string | null
          contact_name?: string | null
          created_at?: string
          history?: Json | null
          id?: string
          name?: string
          sector?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "companies_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "companies_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
        ]
      }
      drives: {
        Row: {
          active_rule_id: string | null
          college_id: string
          company_id: string
          created_at: string
          drive_date: string | null
          id: string
          jd_id: string | null
          rounds: Json | null
          status: string | null
          title: string | null
        }
        ComputedFields: never
        Insert: {
          active_rule_id?: string | null
          college_id: string
          company_id: string
          created_at?: string
          drive_date?: string | null
          id?: string
          jd_id?: string | null
          rounds?: Json | null
          status?: string | null
          title?: string | null
        }
        Update: {
          active_rule_id?: string | null
          college_id?: string
          company_id?: string
          created_at?: string
          drive_date?: string | null
          id?: string
          jd_id?: string | null
          rounds?: Json | null
          status?: string | null
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "drives_active_rule_id_fkey"
            columns: ["active_rule_id"]
            isOneToOne: false
            referencedRelation: "eligibility_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drives_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drives_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "drives_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drives_jd_id_fkey"
            columns: ["jd_id"]
            isOneToOne: false
            referencedRelation: "jds"
            referencedColumns: ["id"]
          },
        ]
      }
      eligibility_decisions: {
        Row: {
          college_id: string
          created_at: string
          drive_id: string
          eligible: boolean
          failed_clauses: Json | null
          id: string
          inputs: Json | null
          rule_id: string
          rule_version: number
          student_id: string
        }
        ComputedFields: never
        Insert: {
          college_id: string
          created_at?: string
          drive_id: string
          eligible: boolean
          failed_clauses?: Json | null
          id?: string
          inputs?: Json | null
          rule_id: string
          rule_version: number
          student_id: string
        }
        Update: {
          college_id?: string
          created_at?: string
          drive_id?: string
          eligible?: boolean
          failed_clauses?: Json | null
          id?: string
          inputs?: Json | null
          rule_id?: string
          rule_version?: number
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "eligibility_decisions_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eligibility_decisions_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "eligibility_decisions_drive_id_fkey"
            columns: ["drive_id"]
            isOneToOne: false
            referencedRelation: "drives"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eligibility_decisions_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "eligibility_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eligibility_decisions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      eligibility_rules: {
        Row: {
          college_id: string
          created_at: string
          created_by: string | null
          drive_id: string
          id: string
          rule: NonNullable<Json>
          version: number
        }
        ComputedFields: never
        Insert: {
          college_id: string
          created_at?: string
          created_by?: string | null
          drive_id: string
          id?: string
          rule: NonNullable<Json>
          version: number
        }
        Update: {
          college_id?: string
          created_at?: string
          created_by?: string | null
          drive_id?: string
          id?: string
          rule?: NonNullable<Json>
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "eligibility_rules_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eligibility_rules_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "eligibility_rules_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eligibility_rules_drive_id_fkey"
            columns: ["drive_id"]
            isOneToOne: false
            referencedRelation: "drives"
            referencedColumns: ["id"]
          },
        ]
      }
      email_templates: {
        Row: {
          college_id: string | null
          created_at: string
          html: string
          id: string
          name: string
          subject: string
        }
        ComputedFields: never
        Insert: {
          college_id?: string | null
          created_at?: string
          html: string
          id?: string
          name: string
          subject: string
        }
        Update: {
          college_id?: string | null
          created_at?: string
          html?: string
          id?: string
          name?: string
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_templates_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_templates_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
        ]
      }
      evidence: {
        Row: {
          attested_at: string | null
          attested_by: string | null
          college_id: string
          created_at: string
          id: string
          meta: Json | null
          observed_at: string | null
          source_id: string | null
          status: string
          student_id: string
          title: string | null
          type: Database["public"]["Enums"]["evidence_type"]
          url: string | null
        }
        ComputedFields: never
        Insert: {
          attested_at?: string | null
          attested_by?: string | null
          college_id: string
          created_at?: string
          id?: string
          meta?: Json | null
          observed_at?: string | null
          source_id?: string | null
          status?: string
          student_id: string
          title?: string | null
          type: Database["public"]["Enums"]["evidence_type"]
          url?: string | null
        }
        Update: {
          attested_at?: string | null
          attested_by?: string | null
          college_id?: string
          created_at?: string
          id?: string
          meta?: Json | null
          observed_at?: string | null
          source_id?: string | null
          status?: string
          student_id?: string
          title?: string | null
          type?: Database["public"]["Enums"]["evidence_type"]
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "evidence_attested_by_fkey"
            columns: ["attested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "evidence_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      http_cache: {
        Row: {
          body: Json | null
          fetched_at: string
          key: string
          status: number
        }
        ComputedFields: never
        Insert: {
          body?: Json | null
          fetched_at?: string
          key: string
          status: number
        }
        Update: {
          body?: Json | null
          fetched_at?: string
          key?: string
          status?: number
        }
        Relationships: []
      }
      invites: {
        Row: {
          clicked_at: string | null
          college_id: string
          company_id: string
          created_at: string
          drive_id: string | null
          id: string
          jd_id: string | null
          picked_slot: string | null
          proposed_slots: Json | null
          responded_at: string | null
          response: Json | null
          sent_at: string | null
          status: string
          token: string
        }
        ComputedFields: never
        Insert: {
          clicked_at?: string | null
          college_id: string
          company_id: string
          created_at?: string
          drive_id?: string | null
          id?: string
          jd_id?: string | null
          picked_slot?: string | null
          proposed_slots?: Json | null
          responded_at?: string | null
          response?: Json | null
          sent_at?: string | null
          status?: string
          token: string
        }
        Update: {
          clicked_at?: string | null
          college_id?: string
          company_id?: string
          created_at?: string
          drive_id?: string | null
          id?: string
          jd_id?: string | null
          picked_slot?: string | null
          proposed_slots?: Json | null
          responded_at?: string | null
          response?: Json | null
          sent_at?: string | null
          status?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "invites_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "invites_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_drive_id_fkey"
            columns: ["drive_id"]
            isOneToOne: false
            referencedRelation: "drives"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_jd_id_fkey"
            columns: ["jd_id"]
            isOneToOne: false
            referencedRelation: "jds"
            referencedColumns: ["id"]
          },
        ]
      }
      jds: {
        Row: {
          college_id: string
          company_id: string
          created_at: string
          ctc_lpa: number | null
          extracted: Json | null
          id: string
          role: string | null
          text: string | null
        }
        ComputedFields: never
        Insert: {
          college_id: string
          company_id: string
          created_at?: string
          ctc_lpa?: number | null
          extracted?: Json | null
          id?: string
          role?: string | null
          text?: string | null
        }
        Update: {
          college_id?: string
          company_id?: string
          created_at?: string
          ctc_lpa?: number | null
          extracted?: Json | null
          id?: string
          role?: string | null
          text?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "jds_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jds_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "jds_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_paths: {
        Row: {
          college_id: string
          created_at: string
          graph: Json | null
          id: string
          role: string | null
          status: string | null
          student_id: string
        }
        ComputedFields: never
        Insert: {
          college_id: string
          created_at?: string
          graph?: Json | null
          id?: string
          role?: string | null
          status?: string | null
          student_id: string
        }
        Update: {
          college_id?: string
          created_at?: string
          graph?: Json | null
          id?: string
          role?: string | null
          status?: string | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "learning_paths_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_paths_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "learning_paths_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      llm_cache: {
        Row: {
          created_at: string
          key: string
          response: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          key: string
          response: NonNullable<Json>
        }
        Update: {
          created_at?: string
          key?: string
          response?: NonNullable<Json>
        }
        Relationships: []
      }
      market_trends: {
        Row: {
          created_at: string
          demand_pct: number | null
          id: string
          month: string
          skill_id: string
          source: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          demand_pct?: number | null
          id?: string
          month: string
          skill_id: string
          source?: string | null
        }
        Update: {
          created_at?: string
          demand_pct?: number | null
          id?: string
          month?: string
          skill_id?: string
          source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "market_trends_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      mock_attempts: {
        Row: {
          aptitude_max: number | null
          aptitude_score: number | null
          coding_max: number | null
          coding_score: number | null
          college_id: string
          completed_at: string | null
          created_at: string
          id: string
          interview_max: number | null
          interview_score: number | null
          report: Json | null
          role: string | null
          started_at: string | null
          status: string | null
          student_id: string
          weak_topics: string[]
        }
        ComputedFields: never
        Insert: {
          aptitude_max?: number | null
          aptitude_score?: number | null
          coding_max?: number | null
          coding_score?: number | null
          college_id: string
          completed_at?: string | null
          created_at?: string
          id?: string
          interview_max?: number | null
          interview_score?: number | null
          report?: Json | null
          role?: string | null
          started_at?: string | null
          status?: string | null
          student_id: string
          weak_topics?: string[]
        }
        Update: {
          aptitude_max?: number | null
          aptitude_score?: number | null
          coding_max?: number | null
          coding_score?: number | null
          college_id?: string
          completed_at?: string | null
          created_at?: string
          id?: string
          interview_max?: number | null
          interview_score?: number | null
          report?: Json | null
          role?: string | null
          started_at?: string | null
          status?: string | null
          student_id?: string
          weak_topics?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "mock_attempts_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mock_attempts_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "mock_attempts_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          college_id: string
          created_at: string
          id: string
          link: string | null
          read: boolean
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          college_id: string
          created_at?: string
          id?: string
          link?: string | null
          read?: boolean
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          college_id?: string
          created_at?: string
          id?: string
          link?: string | null
          read?: boolean
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      offers: {
        Row: {
          accepted: boolean | null
          application_id: string
          college_id: string
          created_at: string
          ctc_lpa: number | null
          id: string
        }
        ComputedFields: never
        Insert: {
          accepted?: boolean | null
          application_id: string
          college_id: string
          created_at?: string
          ctc_lpa?: number | null
          id?: string
        }
        Update: {
          accepted?: boolean | null
          application_id?: string
          college_id?: string
          created_at?: string
          ctc_lpa?: number | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "offers_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offers_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offers_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
        ]
      }
      outbox: {
        Row: {
          attachments: Json | null
          college_id: string | null
          created_at: string
          error: string | null
          html: string
          id: string
          provider: string
          provider_id: string | null
          sent_at: string | null
          status: string
          subject: string
          template: string | null
          to_email: string
        }
        ComputedFields: never
        Insert: {
          attachments?: Json | null
          college_id?: string | null
          created_at?: string
          error?: string | null
          html: string
          id?: string
          provider?: string
          provider_id?: string | null
          sent_at?: string | null
          status?: string
          subject: string
          template?: string | null
          to_email: string
        }
        Update: {
          attachments?: Json | null
          college_id?: string | null
          created_at?: string
          error?: string | null
          html?: string
          id?: string
          provider?: string
          provider_id?: string | null
          sent_at?: string | null
          status?: string
          subject?: string
          template?: string | null
          to_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "outbox_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbox_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
        ]
      }
      path_tasks: {
        Row: {
          college_id: string
          created_at: string
          evidence_id: string | null
          id: string
          kind: string
          order_index: number | null
          path_id: string
          resource_url: string | null
          skill_id: string | null
          status: string
          title: string | null
        }
        ComputedFields: never
        Insert: {
          college_id: string
          created_at?: string
          evidence_id?: string | null
          id?: string
          kind: string
          order_index?: number | null
          path_id: string
          resource_url?: string | null
          skill_id?: string | null
          status?: string
          title?: string | null
        }
        Update: {
          college_id?: string
          created_at?: string
          evidence_id?: string | null
          id?: string
          kind?: string
          order_index?: number | null
          path_id?: string
          resource_url?: string | null
          skill_id?: string | null
          status?: string
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "path_tasks_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "path_tasks_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "path_tasks_evidence_id_fkey"
            columns: ["evidence_id"]
            isOneToOne: false
            referencedRelation: "evidence"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "path_tasks_path_id_fkey"
            columns: ["path_id"]
            isOneToOne: false
            referencedRelation: "learning_paths"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "path_tasks_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_views: {
        Row: {
          college_id: string
          created_at: string
          id: string
          recruiter_id: string
          student_id: string
          viewed_at: string
        }
        ComputedFields: never
        Insert: {
          college_id: string
          created_at?: string
          id?: string
          recruiter_id: string
          student_id: string
          viewed_at?: string
        }
        Update: {
          college_id?: string
          created_at?: string
          id?: string
          recruiter_id?: string
          student_id?: string
          viewed_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_views_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_views_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "profile_views_recruiter_id_fkey"
            columns: ["recruiter_id"]
            isOneToOne: false
            referencedRelation: "recruiters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_views_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          college_id: string | null
          created_at: string
          dept: string | null
          email: string | null
          full_name: string | null
          id: string
          role: Database["public"]["Enums"]["user_role"]
          university_id: string | null
        }
        ComputedFields: never
        Insert: {
          college_id?: string | null
          created_at?: string
          dept?: string | null
          email?: string | null
          full_name?: string | null
          id: string
          role: Database["public"]["Enums"]["user_role"]
          university_id?: string | null
        }
        Update: {
          college_id?: string | null
          created_at?: string
          dept?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
          role?: Database["public"]["Enums"]["user_role"]
          university_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "profiles_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "universities"
            referencedColumns: ["id"]
          },
        ]
      }
      question_secrets: {
        Row: {
          answer: NonNullable<Json>
          college_id: string | null
          created_at: string
          question_id: string
        }
        ComputedFields: never
        Insert: {
          answer: NonNullable<Json>
          college_id?: string | null
          created_at?: string
          question_id: string
        }
        Update: {
          answer?: NonNullable<Json>
          college_id?: string | null
          created_at?: string
          question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "question_secrets_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_secrets_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "question_secrets_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: true
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
        ]
      }
      questions: {
        Row: {
          approved: boolean
          college_id: string | null
          content: NonNullable<Json>
          created_at: string
          difficulty: number | null
          id: string
          role: string | null
          topic: string | null
          type: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          college_id?: string | null
          content: NonNullable<Json>
          created_at?: string
          difficulty?: number | null
          id?: string
          role?: string | null
          topic?: string | null
          type: string
        }
        Update: {
          approved?: boolean
          college_id?: string | null
          content?: NonNullable<Json>
          created_at?: string
          difficulty?: number | null
          id?: string
          role?: string | null
          topic?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "questions_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
        ]
      }
      quiz_attempts: {
        Row: {
          answers: Json | null
          college_id: string
          created_at: string
          evidence_id: string | null
          id: string
          max: number | null
          question_ids: string[]
          score: number | null
          skill_slug: string
          started_at: string
          status: string
          student_id: string
          submitted_at: string | null
        }
        ComputedFields: never
        Insert: {
          answers?: Json | null
          college_id: string
          created_at?: string
          evidence_id?: string | null
          id?: string
          max?: number | null
          question_ids: string[]
          score?: number | null
          skill_slug: string
          started_at?: string
          status?: string
          student_id: string
          submitted_at?: string | null
        }
        Update: {
          answers?: Json | null
          college_id?: string
          created_at?: string
          evidence_id?: string | null
          id?: string
          max?: number | null
          question_ids?: string[]
          score?: number | null
          skill_slug?: string
          started_at?: string
          status?: string
          student_id?: string
          submitted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quiz_attempts_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_attempts_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "quiz_attempts_evidence_id_fkey"
            columns: ["evidence_id"]
            isOneToOne: false
            referencedRelation: "evidence"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_attempts_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          count: number
          key: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          key: string
          window_start: string
        }
        Update: {
          count?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      recruiter_access: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          college_id: string
          created_at: string
          drive_id: string
          id: string
          recruiter_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          college_id: string
          created_at?: string
          drive_id: string
          id?: string
          recruiter_id: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          college_id?: string
          created_at?: string
          drive_id?: string
          id?: string
          recruiter_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recruiter_access_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruiter_access_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruiter_access_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "recruiter_access_drive_id_fkey"
            columns: ["drive_id"]
            isOneToOne: false
            referencedRelation: "drives"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruiter_access_recruiter_id_fkey"
            columns: ["recruiter_id"]
            isOneToOne: false
            referencedRelation: "recruiters"
            referencedColumns: ["id"]
          },
        ]
      }
      recruiter_feedback: {
        Row: {
          application_id: string
          college_id: string
          comment: string | null
          created_at: string
          id: string
          rating: number
          recruiter_id: string
          round: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          college_id: string
          comment?: string | null
          created_at?: string
          id?: string
          rating: number
          recruiter_id: string
          round: string
        }
        Update: {
          application_id?: string
          college_id?: string
          comment?: string | null
          created_at?: string
          id?: string
          rating?: number
          recruiter_id?: string
          round?: string
        }
        Relationships: [
          {
            foreignKeyName: "recruiter_feedback_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruiter_feedback_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruiter_feedback_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "recruiter_feedback_recruiter_id_fkey"
            columns: ["recruiter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      recruiters: {
        Row: {
          company_id: string
          created_at: string
          id: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recruiters_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruiters_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      risk_scores: {
        Row: {
          approval_id: string | null
          band: string | null
          college_id: string
          created_at: string
          id: string
          model_version: string | null
          notified_at: string | null
          prob_placed: number | null
          reasons: Json | null
          student_id: string
        }
        ComputedFields: never
        Insert: {
          approval_id?: string | null
          band?: string | null
          college_id: string
          created_at?: string
          id?: string
          model_version?: string | null
          notified_at?: string | null
          prob_placed?: number | null
          reasons?: Json | null
          student_id: string
        }
        Update: {
          approval_id?: string | null
          band?: string | null
          college_id?: string
          created_at?: string
          id?: string
          model_version?: string | null
          notified_at?: string | null
          prob_placed?: number | null
          reasons?: Json | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "risk_scores_approval_id_fkey"
            columns: ["approval_id"]
            isOneToOne: false
            referencedRelation: "approvals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risk_scores_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risk_scores_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "risk_scores_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      share_consents: {
        Row: {
          college_id: string
          company_id: string
          created_at: string
          granted: boolean
          id: string
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          college_id: string
          company_id: string
          created_at?: string
          granted?: boolean
          id?: string
          student_id: string
          updated_at?: string
        }
        Update: {
          college_id?: string
          company_id?: string
          created_at?: string
          granted?: boolean
          id?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "share_consents_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "share_consents_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "share_consents_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "share_consents_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      skill_state_history: {
        Row: {
          college_id: string
          created_at: string
          evidence_id: string | null
          from_state: Database["public"]["Enums"]["skill_state"] | null
          id: string
          reason: string | null
          skill_id: string
          student_id: string
          to_state: Database["public"]["Enums"]["skill_state"]
        }
        ComputedFields: never
        Insert: {
          college_id: string
          created_at?: string
          evidence_id?: string | null
          from_state?: Database["public"]["Enums"]["skill_state"] | null
          id?: string
          reason?: string | null
          skill_id: string
          student_id: string
          to_state: Database["public"]["Enums"]["skill_state"]
        }
        Update: {
          college_id?: string
          created_at?: string
          evidence_id?: string | null
          from_state?: Database["public"]["Enums"]["skill_state"] | null
          id?: string
          reason?: string | null
          skill_id?: string
          student_id?: string
          to_state?: Database["public"]["Enums"]["skill_state"]
        }
        Relationships: [
          {
            foreignKeyName: "skill_state_history_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "skill_state_history_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "skill_state_history_evidence_id_fkey"
            columns: ["evidence_id"]
            isOneToOne: false
            referencedRelation: "evidence"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "skill_state_history_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "skill_state_history_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      skills: {
        Row: {
          aliases: string[]
          category: Database["public"]["Enums"]["skill_category"]
          created_at: string
          id: string
          name: string
          slug: string
        }
        ComputedFields: never
        Insert: {
          aliases?: string[]
          category: Database["public"]["Enums"]["skill_category"]
          created_at?: string
          id?: string
          name: string
          slug: string
        }
        Update: {
          aliases?: string[]
          category?: Database["public"]["Enums"]["skill_category"]
          created_at?: string
          id?: string
          name?: string
          slug?: string
        }
        Relationships: []
      }
      sources: {
        Row: {
          college_id: string
          consent_granted_at: string | null
          consent_on: boolean
          created_at: string
          handle: string | null
          id: string
          last_synced: string | null
          owner_verified: boolean
          ownership_code: string | null
          revoked_at: string | null
          student_id: string
          type: Database["public"]["Enums"]["source_type"]
        }
        ComputedFields: never
        Insert: {
          college_id: string
          consent_granted_at?: string | null
          consent_on?: boolean
          created_at?: string
          handle?: string | null
          id?: string
          last_synced?: string | null
          owner_verified?: boolean
          ownership_code?: string | null
          revoked_at?: string | null
          student_id: string
          type: Database["public"]["Enums"]["source_type"]
        }
        Update: {
          college_id?: string
          consent_granted_at?: string | null
          consent_on?: boolean
          created_at?: string
          handle?: string | null
          id?: string
          last_synced?: string | null
          owner_verified?: boolean
          ownership_code?: string | null
          revoked_at?: string | null
          student_id?: string
          type?: Database["public"]["Enums"]["source_type"]
        }
        Relationships: [
          {
            foreignKeyName: "sources_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sources_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "sources_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      student_skills: {
        Row: {
          college_id: string
          confidence: number | null
          created_at: string
          evidence_ids: string[]
          expires_at: string | null
          expiring_soon: boolean
          expiry_notified_for: string | null
          explanation: Json | null
          id: string
          origin: string | null
          skill_id: string
          state: Database["public"]["Enums"]["skill_state"]
          student_id: string
          updated_at: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          college_id: string
          confidence?: number | null
          created_at?: string
          evidence_ids?: string[]
          expires_at?: string | null
          expiring_soon?: boolean
          expiry_notified_for?: string | null
          explanation?: Json | null
          id?: string
          origin?: string | null
          skill_id: string
          state?: Database["public"]["Enums"]["skill_state"]
          student_id: string
          updated_at?: string
          verified_at?: string | null
        }
        Update: {
          college_id?: string
          confidence?: number | null
          created_at?: string
          evidence_ids?: string[]
          expires_at?: string | null
          expiring_soon?: boolean
          expiry_notified_for?: string | null
          explanation?: Json | null
          id?: string
          origin?: string | null
          skill_id?: string
          state?: Database["public"]["Enums"]["skill_state"]
          student_id?: string
          updated_at?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_skills_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_skills_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "student_skills_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_skills_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      students: {
        Row: {
          academics_verified: boolean
          active_backlogs: number
          batch: number | null
          branch: string | null
          category: string | null
          cgpa: number | null
          college_id: string
          created_at: string
          ctc_lpa: number | null
          dob: string | null
          fairness_consent: boolean
          full_name: string
          gender: string | null
          id: string
          mentor_id: string | null
          outcome: Database["public"]["Enums"]["outcome_type"] | null
          past_backlogs: number
          pct_10: number | null
          pct_12: number | null
          roll_no: string | null
          target_role: string | null
          is_minor: boolean | null
        }
        ComputedFields: "is_minor"
        Insert: {
          academics_verified?: boolean
          active_backlogs?: number
          batch?: number | null
          branch?: string | null
          category?: string | null
          cgpa?: number | null
          college_id: string
          created_at?: string
          ctc_lpa?: number | null
          dob?: string | null
          fairness_consent?: boolean
          full_name: string
          gender?: string | null
          id: string
          mentor_id?: string | null
          outcome?: Database["public"]["Enums"]["outcome_type"] | null
          past_backlogs?: number
          pct_10?: number | null
          pct_12?: number | null
          roll_no?: string | null
          target_role?: string | null
        }
        Update: {
          academics_verified?: boolean
          active_backlogs?: number
          batch?: number | null
          branch?: string | null
          category?: string | null
          cgpa?: number | null
          college_id?: string
          created_at?: string
          ctc_lpa?: number | null
          dob?: string | null
          fairness_consent?: boolean
          full_name?: string
          gender?: string | null
          id?: string
          mentor_id?: string | null
          outcome?: Database["public"]["Enums"]["outcome_type"] | null
          past_backlogs?: number
          pct_10?: number | null
          pct_12?: number | null
          roll_no?: string | null
          target_role?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "students_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "students_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_mentor_id_fkey"
            columns: ["mentor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      universities: {
        Row: {
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      workshops: {
        Row: {
          after_pct: number | null
          batch: number | null
          before_pct: number | null
          branch: string | null
          college_id: string
          created_at: string
          date: string | null
          id: string
          skill_id: string | null
          title: string | null
        }
        ComputedFields: never
        Insert: {
          after_pct?: number | null
          batch?: number | null
          before_pct?: number | null
          branch?: string | null
          college_id: string
          created_at?: string
          date?: string | null
          id?: string
          skill_id?: string | null
          title?: string | null
        }
        Update: {
          after_pct?: number | null
          batch?: number | null
          before_pct?: number | null
          branch?: string | null
          college_id?: string
          created_at?: string
          date?: string | null
          id?: string
          skill_id?: string | null
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "workshops_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "colleges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workshops_college_id_fkey"
            columns: ["college_id"]
            isOneToOne: false
            referencedRelation: "v_university_rollup"
            referencedColumns: ["college_id"]
          },
          {
            foreignKeyName: "workshops_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      v_university_rollup: {
        Row: {
          college_id: string | null
          college_name: string | null
          placed: number | null
          students: number | null
          verified_coverage_pct: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      admin_reset_demo: { Args: Record<PropertyKey, never>; Returns: undefined }
      admin_set_audit_triggers: {
        Args: { p_enabled: boolean }
        Returns: undefined
      }
      audit_hash: {
        Args: {
          p_prev: string
          r: Omit<
            Database["public"]["Tables"]["audit_log"]["Row"],
            Database["public"]["Tables"]["audit_log"]["ComputedFields"]
          >
        }
        Returns: string
      }
      auth_college: { Args: Record<PropertyKey, never>; Returns: string }
      auth_role: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["user_role"]
      }
      auth_university: { Args: Record<PropertyKey, never>; Returns: string }
      can_read_evidence_file: { Args: { p_name: string }; Returns: boolean }
      expire_skills: { Args: Record<PropertyKey, never>; Returns: Json }
      fn_heatmap: {
        Args: { p_batch: number; p_branch?: string }
        Returns: {
          branch: string
          demand_pct: number
          demand_rank: number
          pct: number
          skill_name: string
          skill_slug: string
          students: number
          verified: number
        }[]
      }
      fn_kpis: {
        Args: { p_role_skills: Json }
        Returns: {
          batch: number
          gap_closure_rate: number
          median_days_to_shortlist: number
          offered: number
          placed: number
          placement_rate: number
          recruiter_engagement: number
          recruiters: number
          shortlist_to_offer: number
          shortlisted: number
          students: number
          verified_skill_coverage: number
        }[]
      }
      hit_rate_limit: {
        Args: { p_key: string; p_window_sec: number }
        Returns: number
      }
      is_minor: {
        Args: {
          s: Omit<
            Database["public"]["Tables"]["students"]["Row"],
            Database["public"]["Tables"]["students"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      is_staff: {
        Args: { p_college: string; p_student?: string }
        Returns: boolean
      }
      log_audit: {
        Args: {
          p_action: string
          p_actor: string
          p_actor_type: string
          p_college: string
          p_entity: string
          p_entity_id: string
          p_payload: Json
        }
        Returns: number
      }
      recruiter_can_see: { Args: { p_student: string }; Returns: boolean }
      verify_audit_chain: {
        Args: { p_college: string }
        Returns: {
          first_broken_id: number
          ok: boolean
          total: number
        }[]
      }
    }
    Enums: {
      app_stage:
        | "applied"
        | "shortlisted"
        | "test"
        | "interview"
        | "offer"
        | "rejected"
        | "withdrawn"
      approval_status: "pending" | "approved" | "rejected" | "overridden"
      evidence_type:
        | "repo"
        | "commit"
        | "leetcode"
        | "codeforces"
        | "badge"
        | "cert"
        | "mock"
        | "quiz"
        | "mentor"
        | "upload"
        | "linkedin"
        | "resume"
      outcome_type:
        | "placed"
        | "higher_studies"
        | "entrepreneur"
        | "unplaced"
        | "competitive_exam"
      skill_category:
        | "frontend"
        | "backend"
        | "dsa"
        | "cloud_devops"
        | "data_ml"
        | "core_cs"
        | "soft"
      skill_state: "claimed" | "verified" | "expired"
      source_type:
        | "github"
        | "leetcode"
        | "codeforces"
        | "credly"
        | "coursera"
        | "linkedin"
        | "resume"
        | "manual"
      user_role:
        | "univ_admin"
        | "college_admin"
        | "dept_coord"
        | "officer"
        | "tpo_staff"
        | "student"
        | "recruiter"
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
    Enums: {
      app_stage: [
        "applied",
        "shortlisted",
        "test",
        "interview",
        "offer",
        "rejected",
        "withdrawn",
      ],
      approval_status: ["pending", "approved", "rejected", "overridden"],
      evidence_type: [
        "repo",
        "commit",
        "leetcode",
        "codeforces",
        "badge",
        "cert",
        "mock",
        "quiz",
        "mentor",
        "upload",
        "linkedin",
        "resume",
      ],
      outcome_type: [
        "placed",
        "higher_studies",
        "entrepreneur",
        "unplaced",
        "competitive_exam",
      ],
      skill_category: [
        "frontend",
        "backend",
        "dsa",
        "cloud_devops",
        "data_ml",
        "core_cs",
        "soft",
      ],
      skill_state: ["claimed", "verified", "expired"],
      source_type: [
        "github",
        "leetcode",
        "codeforces",
        "credly",
        "coursera",
        "linkedin",
        "resume",
        "manual",
      ],
      user_role: [
        "univ_admin",
        "college_admin",
        "dept_coord",
        "officer",
        "tpo_staff",
        "student",
        "recruiter",
      ],
    },
  },
} as const
