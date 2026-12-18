import { Image } from "lucide-react";
import { useState } from "react";
import type { CampaignDetailRecord } from "../../api/campaigns";
import ActionButton from "../../components/ActionButton";
import TablePicturePicker from "./TablePicturePicker";

type TablePictureButtonProps = {
  campaign: Pick<CampaignDetailRecord, "id" | "tablePicture" | "tablePictures">;
  size?: "xs" | "sm";
};

/** Opens the picture picker. Works with or without a running encounter. */
function TablePictureButton({ campaign, size = "sm" }: TablePictureButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const isShowing = campaign.tablePicture !== null;

  return (
    <>
      <ActionButton
        actionType="INFO"
        variant={isShowing ? "FILL" : "OUTLINE"}
        fullWidth={false}
        size={size}
        icon={<Image size={size === "xs" ? 14 : 16} aria-hidden="true" />}
        onClick={() => setIsOpen(true)}
      >
        {isShowing ? "Picture shown" : "Table picture"}
      </ActionButton>
      {isOpen ? <TablePicturePicker campaign={campaign} onClose={() => setIsOpen(false)} /> : null}
    </>
  );
}

export default TablePictureButton;
