import React, { useState, useCallback, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Editor } from "@/components/ui/Editor";
import { ImageUpload } from "@/components/ui/ImageUpload";
import { useProfile } from "@/hooks/useProfile";
import { supabase } from "@/lib/supabase";
import {
  CommitmentType,
  OpportunityType,
  WorkLanguage,
} from "@/types/volunteer";
import { MAX_OPPORTUNITIES_PER_CHARITY } from "@/types/charity";
import { useTranslation } from "@/hooks/useTranslation";
import { Logger } from "@/utils/logger";
import { AlertCircle, AlertTriangle } from "lucide-react";
import { OpportunityDetailFields } from "./OpportunityDetailFields";
import {
  parseOptionalInt,
  validateOpportunityDetails,
} from "@/utils/opportunityDetails";

interface FormSelectProps {
  label: string;
  name: string;
  value: string;
  onChange: (_e: React.ChangeEvent<HTMLSelectElement>) => void;
  children: React.ReactNode;
}

/** Labeled select field for opportunity form. */
const FormSelect: React.FC<FormSelectProps> = ({
  label,
  name,
  value,
  onChange,
  children,
}) => (
  <div>
    <label className="block text-sm font-medium text-gray-700 mb-1">
      {label}
    </label>
    <select
      name={name}
      value={value}
      onChange={onChange}
      className="block w-full border-[1.5px] border-[#e1e4e8] rounded-lg px-4 py-3 text-base transition-all duration-200 bg-[#fafbfc] focus:border-[#0366d6] focus:shadow-[0_0_0_3px_rgba(3,102,214,0.1)] focus:bg-white focus:outline-none"
      required
    >
      {children}
    </select>
  </div>
);

interface OpportunityFormProps {
  opportunityId?: string;
  onSuccess?: () => void;
  onCancel?: () => void;
}

/** Form for creating or editing volunteer opportunities with validation and limit checking. */
export const OpportunityForm: React.FC<OpportunityFormProps> = ({
  opportunityId,
  onSuccess,
  onCancel,
}) => {
  const isEditMode = Boolean(opportunityId);
  const { profile } = useProfile();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const [formData, setFormData] = useState({
    title: "",
    description: "<p></p>", // Empty paragraph for Tiptap editor
    skills: "",
    commitment: CommitmentType._SHORT_TERM,
    location: "",
    type: OpportunityType._REMOTE,
    workLanguage: WorkLanguage.ENGLISH,
    status: "active",
    imageUrl: "",
    imagePath: "",
    schedule: "",
    startDate: "",
    endDate: "",
    applicationDeadline: "",
    volunteersNeeded: "",
    minimumAge: "",
    requirements: "",
    benefits: "",
    backgroundCheckRequired: false,
    trainingProvided: false,
  });

  const [loading, setLoading] = useState(false);
  const [loadingOpportunity, setLoadingOpportunity] = useState(isEditMode);
  const [initialStatus, setInitialStatus] = useState<string>("active");
  const [error, setError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<
    Record<string, string>
  >({});
  const [activeOpportunityCount, setActiveOpportunityCount] =
    useState<number>(0);
  const [checkingLimit, setCheckingLimit] = useState(true);

  // Load existing opportunity when editing
  useEffect(() => {
    if (!opportunityId || !profile?.id) {
      setLoadingOpportunity(false);
      return;
    }

    /** Load the opportunity being edited into the form. */
    const loadOpportunity = async () => {
      try {
        setLoadingOpportunity(true);
        const { data, error: fetchError } = await supabase
          .from("volunteer_opportunities")
          .select("*")
          .eq("id", opportunityId)
          .eq("charity_id", profile.id)
          .single();

        if (fetchError || !data) {
          setError(
            t("volunteer.opportunityNotFound", "Opportunity not found."),
          );
          return;
        }

        const loadedStatus = (data.status as string) || "active";
        setInitialStatus(loadedStatus);
        setFormData({
          title: (data.title as string) || "",
          description: (data.description as string) || "<p></p>",
          skills: Array.isArray(data.skills)
            ? (data.skills as string[]).join(", ")
            : "",
          commitment:
            (data.commitment as CommitmentType) || CommitmentType._SHORT_TERM,
          location: (data.location as string) || "",
          type: (data.type as OpportunityType) || OpportunityType._REMOTE,
          workLanguage:
            (data.work_language as WorkLanguage) || WorkLanguage.ENGLISH,
          status: loadedStatus,
          imageUrl: (data.image_url as string) || "",
          imagePath: (data.image_path as string) || "",
          schedule: (data.schedule as string) || "",
          startDate: (data.start_date as string) || "",
          endDate: (data.end_date as string) || "",
          applicationDeadline: (data.application_deadline as string) || "",
          volunteersNeeded:
            data.volunteers_needed !== null &&
            data.volunteers_needed !== undefined
              ? String(data.volunteers_needed)
              : "",
          minimumAge:
            data.minimum_age !== null && data.minimum_age !== undefined
              ? String(data.minimum_age)
              : "",
          requirements: (data.requirements as string) || "",
          benefits: (data.benefits as string) || "",
          backgroundCheckRequired: Boolean(data.background_check_required),
          trainingProvided: Boolean(data.training_provided),
        });
      } catch (err) {
        Logger.error("Failed to load volunteer opportunity", {
          error: err,
          opportunityId,
        });
        setError(
          t(
            "volunteer.loadOpportunityFailed",
            "Failed to load opportunity details.",
          ),
        );
      } finally {
        setLoadingOpportunity(false);
      }
    };

    loadOpportunity();
  }, [opportunityId, profile?.id, t]);

  // Check how many active opportunities the charity already has
  useEffect(() => {
    /** Checks the charity's active opportunity count against the maximum allowed. */
    const checkOpportunityLimit = async () => {
      if (!profile?.id) {
        setCheckingLimit(false);
        return;
      }

      try {
        const { count, error: countError } = await supabase
          .from("volunteer_opportunities")
          .select("*", { count: "exact", head: true })
          .eq("charity_id", profile.id)
          .eq("status", "active");

        if (countError) {
          Logger.warn("Error checking opportunity count", {
            error: countError,
          });
        } else {
          setActiveOpportunityCount(count ?? 0);
        }
      } catch (err) {
        Logger.warn("Exception checking opportunity count", { error: err });
      } finally {
        setCheckingLimit(false);
      }
    };

    checkOpportunityLimit();
  }, [profile?.id]);

  const isActivatingClosedOpportunity =
    isEditMode && initialStatus !== "active" && formData.status === "active";
  const hasReachedLimit =
    (!isEditMode || isActivatingClosedOpportunity) &&
    activeOpportunityCount >= MAX_OPPORTUNITIES_PER_CHARITY;

  // Safely strip HTML by removing individual characters that could form HTML
  // This prevents incomplete multi-character sanitization vulnerabilities
  const stripHtmlTags = (input: string): string => {
    // Remove all < and > characters which are the core of HTML tags
    // This is more secure than trying to match complete tag patterns
    return input.replaceAll(/[<>]/g, "");
  };

  const validateField = useCallback(
    (name: string, value: string): string => {
      switch (name) {
        case "title":
          return value.trim().length > 0
            ? ""
            : t("volunteer.validation.titleRequired", "Title is required");
        case "description": {
          // Safely strip HTML tags to check if there's actual content
          const textContent = stripHtmlTags(value).trim();
          return textContent.length > 0
            ? ""
            : t(
                "volunteer.validation.descriptionRequired",
                "Description is required",
              );
        }
        case "skills":
          return value.trim().length > 0
            ? ""
            : t(
                "volunteer.validation.skillsRequired",
                "At least one skill is required",
              );
        case "location":
          return value.trim().length > 0
            ? ""
            : t(
                "volunteer.validation.locationRequired",
                "Location is required",
              );
        default:
          return "";
      }
    },
    [t],
  );

  const handleChange = useCallback(
    (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) => {
      const { name, value, type } = e.target;
      const nextValue =
        type === "checkbox" ? (e.target as HTMLInputElement).checked : value;
      setFormData((prev) => ({ ...prev, [name]: nextValue }));

      // Clear validation error for this field
      if (validationErrors[name]) {
        setValidationErrors((prev) => {
          const { [name]: _, ...rest } = prev;
          return rest;
        });
      }
    },
    [validationErrors],
  );

  const handleDescriptionChange = useCallback(
    (content: string) => {
      setFormData((prev) => ({ ...prev, description: content }));
      // Clear validation error for description
      if (validationErrors.description) {
        setValidationErrors((prev) => {
          const { description: _description, ...rest } = prev;
          return rest;
        });
      }
    },
    [validationErrors.description],
  );

  const handleImageChange = useCallback(
    (url: string | null, path: string | null) => {
      setFormData((prev) => ({
        ...prev,
        imageUrl: url ?? "",
        imagePath: path ?? "",
      }));
    },
    [],
  );

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();

      if (!profile?.id) {
        setError(t("volunteer.profileNotFound", "User profile not found"));
        return;
      }

      try {
        setLoading(true);
        setError(null);
        setValidationErrors({});

        // Validate all required fields
        const errors: Record<string, string> = {};

        const fieldsToValidate = [
          { name: "title", value: formData.title },
          { name: "description", value: formData.description },
          { name: "skills", value: formData.skills },
          { name: "location", value: formData.location },
        ];

        fieldsToValidate.forEach(({ name, value }) => {
          const error = validateField(name, value);
          if (error) {
            errors[name] = error;
          }
        });

        const detailErrors = validateOpportunityDetails(formData);
        if (detailErrors.volunteersNeeded) {
          errors.volunteersNeeded = t(
            "volunteer.validation.volunteersNeeded",
            "Enter a number of 1 or more",
          );
        }
        if (detailErrors.minimumAge) {
          errors.minimumAge = t(
            "volunteer.validation.minimumAge",
            "Enter an age between 0 and 120",
          );
        }
        if (detailErrors.endDate) {
          errors.endDate = t(
            "volunteer.validation.endDate",
            "End date must be on or after the start date",
          );
        }

        // If there are validation errors, don't submit
        if (Object.keys(errors).length > 0) {
          setValidationErrors(errors);
          throw new Error(
            t(
              "volunteer.correctErrors",
              "Please correct the validation errors",
            ),
          );
        }

        const payload = {
          title: formData.title.trim(),
          description: formData.description.trim(),
          skills: formData.skills
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          commitment: formData.commitment,
          location: formData.location.trim(),
          type: formData.type,
          work_language: formData.workLanguage,
          status: isEditMode ? formData.status : "active",
          image_url: formData.imageUrl || null,
          image_path: formData.imagePath || null,
          schedule: formData.schedule.trim() || null,
          start_date: formData.startDate || null,
          end_date: formData.endDate || null,
          application_deadline: formData.applicationDeadline || null,
          volunteers_needed: parseOptionalInt(formData.volunteersNeeded),
          minimum_age: parseOptionalInt(formData.minimumAge),
          requirements: formData.requirements.trim() || null,
          benefits: formData.benefits.trim() || null,
          background_check_required: formData.backgroundCheckRequired,
          training_provided: formData.trainingProvided,
        };

        Logger.info(
          isEditMode
            ? "Updating volunteer opportunity"
            : "Creating volunteer opportunity",
          {
            charityId: profile.id,
            opportunityId,
            title: payload.title,
          },
        );

        const { error: submitError } = isEditMode
          ? await supabase
              .from("volunteer_opportunities")
              .update(payload)
              .eq("id", opportunityId as string)
              .eq("charity_id", profile.id)
          : await supabase.from("volunteer_opportunities").insert({
              charity_id: profile.id,
              ...payload,
            });

        if (submitError) throw submitError;

        Logger.info(
          isEditMode
            ? "Volunteer opportunity updated"
            : "Volunteer opportunity created",
          {
            charityId: profile.id,
            opportunityId,
            title: formData.title,
          },
        );

        if (onSuccess) {
          onSuccess();
        } else {
          navigate("/charity-portal");
        }
      } catch (err) {
        const errorMessage =
          err instanceof Error
            ? err.message
            : isEditMode
              ? t("volunteer.updateFailed", "Failed to update opportunity")
              : t("volunteer.createFailed", "Failed to create opportunity");
        setError(errorMessage);
        Logger.error(
          isEditMode
            ? "Failed to update volunteer opportunity"
            : "Failed to create volunteer opportunity",
          { error: err },
        );
      } finally {
        setLoading(false);
      }
    },
    [
      formData,
      isEditMode,
      opportunityId,
      profile?.id,
      onSuccess,
      navigate,
      t,
      validateField,
    ],
  );

  /** Converts a snake_case language code to Title Case display name. */
  const formatLanguageName = (language: string): string => {
    return language
      .split("_")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
  };

  /** Returns the appropriate submit button label based on form state. */
  const getSubmitButtonText = (): string => {
    if (loading) {
      return isEditMode
        ? t("common.saving", "Saving...")
        : t("common.creating", "Creating...");
    }
    if (checkingLimit || loadingOpportunity) {
      return t("common.loading", "Loading...");
    }
    return isEditMode
      ? t("common.saveChanges", "Save Changes")
      : t("volunteer.createOpportunity", "Create Opportunity");
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white rounded-lg shadow-md p-6 space-y-6"
    >
      <h2 className="text-xl font-semibold text-gray-900">
        {isEditMode
          ? t("volunteer.editOpportunity", "Edit Volunteer Opportunity")
          : t("volunteer.createOpportunity", "Create Volunteer Opportunity")}
      </h2>

      {hasReachedLimit && (
        <div className="p-4 bg-amber-50 border border-amber-200 text-amber-800 rounded-md flex items-start">
          <AlertTriangle className="h-5 w-5 text-amber-500 mt-0.5 mr-2 flex-shrink-0" />
          <p>
            <span className="font-medium block">
              {t("volunteer.limitReached", "Opportunity Limit Reached")}
            </span>
            <span className="text-sm mt-1 block">
              {t(
                "volunteer.limitReachedMessage",
                `You have reached the maximum of ${MAX_OPPORTUNITIES_PER_CHARITY} active volunteer opportunities. Please close or complete an existing opportunity before creating a new one.`,
              )}
            </span>
          </p>
        </div>
      )}

      {!hasReachedLimit && !checkingLimit && (
        <div className="p-3 bg-blue-50 border border-blue-200 text-blue-700 rounded-md text-sm">
          {t(
            "volunteer.opportunityCount",
            `You have ${activeOpportunityCount} of ${MAX_OPPORTUNITIES_PER_CHARITY} active opportunities.`,
          )}
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 text-red-600 rounded-md flex items-start">
          <AlertCircle className="h-5 w-5 text-red-500 mt-0.5 mr-2 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}
      <Input
        label={t("volunteer.opportunityTitle", "Opportunity Title")}
        name="title"
        value={formData.title}
        onChange={handleChange}
        variant="enhanced"
        required
        error={validationErrors["title"]}
      />

      <div>
        <label
          htmlFor="opportunity-description"
          className="block text-sm font-medium text-gray-700 mb-1"
        >
          {t("volunteer.description", "Description")}
        </label>
        <Editor
          id="opportunity-description"
          content={formData.description}
          onChange={handleDescriptionChange}
          placeholder={t(
            "volunteer.descriptionPlaceholder",
            "Describe the volunteer opportunity in detail...",
          )}
          variant="enhanced"
        />
        {validationErrors["description"] && (
          <p className="mt-1 text-sm text-red-600">
            {validationErrors["description"]}
          </p>
        )}
      </div>

      <ImageUpload
        value={formData.imageUrl}
        onChange={handleImageChange}
        folder={`opportunities/${profile?.id ?? "unknown"}`}
        label={t("volunteer.headerImage", "Header Image")}
        helpText={t(
          "volunteer.headerImageHelp",
          "Upload an image to display at the top of your opportunity listing",
        )}
      />

      <Input
        label={t("volunteer.skills", "Skills (comma-separated)")}
        name="skills"
        value={formData.skills}
        onChange={handleChange}
        variant="enhanced"
        placeholder={t(
          "volunteer.skillsPlaceholder",
          "e.g., Web Development, Project Management, Translation",
        )}
        required
        error={validationErrors["skills"]}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <FormSelect
          label={t("volunteer.commitment", "Commitment")}
          name="commitment"
          value={formData.commitment}
          onChange={handleChange}
        >
          <option value={CommitmentType._ONE_TIME}>
            {t("volunteer.commitment.oneTime", "One-time")}
          </option>
          <option value={CommitmentType._SHORT_TERM}>
            {t("volunteer.commitment.shortTerm", "Short-term")}
          </option>
          <option value={CommitmentType._LONG_TERM}>
            {t("volunteer.commitment.longTerm", "Long-term")}
          </option>
        </FormSelect>

        <FormSelect
          label={t("volunteer.type", "Type")}
          name="type"
          value={formData.type}
          onChange={handleChange}
        >
          <option value={OpportunityType._REMOTE}>
            {t("volunteer.type.remote", "Remote")}
          </option>
          <option value={OpportunityType._ONSITE}>
            {t("volunteer.type.onsite", "Onsite")}
          </option>
          <option value={OpportunityType._HYBRID}>
            {t("volunteer.type.hybrid", "Hybrid")}
          </option>
        </FormSelect>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Input
          label={t("volunteer.location", "Location")}
          name="location"
          value={formData.location}
          onChange={handleChange}
          variant="enhanced"
          placeholder={t(
            "volunteer.locationPlaceholder",
            "e.g., Remote, New York, Berlin",
          )}
          required
          error={validationErrors["location"]}
        />

        <FormSelect
          label={t("volunteer.workLanguage", "Work Language")}
          name="workLanguage"
          value={formData.workLanguage}
          onChange={handleChange}
        >
          {Object.values(WorkLanguage).map((language) => (
            <option key={language} value={language}>
              {t(`language.${language}`, formatLanguageName(language))}
            </option>
          ))}
        </FormSelect>
      </div>

      {isEditMode && (
        <FormSelect
          label={t("contributions.status", "Status")}
          name="status"
          value={formData.status}
          onChange={handleChange}
        >
          <option value="active">{t("status.active", "Active")}</option>
          <option value="filled">{t("status.filled", "Filled")}</option>
          <option value="closed">{t("status.closed", "Closed")}</option>
        </FormSelect>
      )}

      <OpportunityDetailFields
        values={formData}
        errors={validationErrors}
        onChange={handleChange}
      />

      <div className="flex justify-end space-x-3">
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            {t("common.cancel", "Cancel")}
          </Button>
        )}

        <Button
          type="submit"
          disabled={
            loading || hasReachedLimit || checkingLimit || loadingOpportunity
          }
        >
          {getSubmitButtonText()}
        </Button>
      </div>
    </form>
  );
};
