import React, { useCallback } from "react";
import { ArrowLeft } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { OpportunityForm } from "@/components/volunteer/OpportunityForm";
import { useTranslation } from "@/hooks/useTranslation";

/**
 * Page component for editing an existing volunteer opportunity.
 * @returns React element with the opportunity edit form
 */
const EditOpportunity: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const handleSuccess = useCallback(() => {
    navigate("/charity-portal");
  }, [navigate]);

  const handleBack = useCallback(() => {
    navigate(-1);
  }, [navigate]);

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <Button
        variant="ghost"
        onClick={handleBack}
        className="mb-6 flex items-center text-gray-600 hover:text-gray-900"
      >
        <ArrowLeft className="h-4 w-4 mr-2" />
        {t("common.back", "Back")}
      </Button>

      <OpportunityForm
        opportunityId={id}
        onSuccess={handleSuccess}
        onCancel={handleBack}
      />
    </div>
  );
};

export default EditOpportunity;
