import {
  Button,
  Input,
  Radio,
  Select,
  Switch,
} from "@/components/shared/controls";
import { GearIcon } from "@radix-ui/react-icons";
import { WRITING_FIELD_LIMITS, WRITING_PRESETS, normalizeWordCount } from "@/data/writingProfiles";
import { useArticleWorkspace } from "../workspace-context";
export function CreationSettings() {
  const {
    contentType,
    stickerWords,
    setStickerWords,
    customWords,
    words,
    setCustomWords,
    setWords,
    promptSetId,
    usePromptSet,
    promptSets,
    openPromptMgr,
    layoutMode,
    setLayoutMode,
    layoutSkills,
    layoutSkillKey,
    setLayoutSkillKey,
    useWritingSkill,
    setUseWritingSkill,
    searchEnrich,
    setSearchEnrich,
    writingSkills,
    writingSkillKey,
    setWritingSkillKey,
    writingProfile,
    writingProfileSaved,
    patchWritingProfile,
    selectWritingPreset,
  } = useArticleWorkspace();
  return (
    <div className="creation-settings-grid">
      {contentType === "article" && (
        <>
          <div className="creation-field" style={{ gridColumn: "1 / -1" }}>
            <label htmlFor="creation-writing-preset">写作场景</label>
            <Select
              id="creation-writing-preset"
              value={writingProfile.presetId}
              onChange={selectWritingPreset}
              options={WRITING_PRESETS.map((preset) => ({ value: preset.presetId, label: preset.name }))}
            />
            <span role="status" className={`text-xs ${writingProfileSaved ? "text-muted-foreground" : "text-destructive"}`}>
              {writingProfileSaved ? "档案修改自动保存在本机；切换场景会填入对应预设。" : "本机存储不可用，当前档案尚未保存；仍可用于本次生成。"}
            </span>
          </div>
          <div className="creation-field">
            <label htmlFor="creation-writing-domain">内容领域</label>
            <Input id="creation-writing-domain" value={writingProfile.domain}
              maxLength={WRITING_FIELD_LIMITS.domain} placeholder="如科技、教育、食品、企业服务"
              onChange={(event) => patchWritingProfile({ domain: event.target.value })} />
          </div>
          <div className="creation-field">
            <label htmlFor="creation-writing-audience">目标读者</label>
            <Input id="creation-writing-audience" value={writingProfile.audience}
              maxLength={WRITING_FIELD_LIMITS.audience} placeholder="如零基础用户、行业从业者"
              onChange={(event) => patchWritingProfile({ audience: event.target.value })} />
          </div>
          <div className="creation-field">
            <label htmlFor="creation-writing-tone">表达语气</label>
            <Input id="creation-writing-tone" value={writingProfile.tone}
              maxLength={WRITING_FIELD_LIMITS.tone} placeholder="如专业克制、轻松有趣"
              onChange={(event) => patchWritingProfile({ tone: event.target.value })} />
          </div>
          <div className="creation-field">
            <label htmlFor="creation-writing-purpose">写作目的</label>
            <Input id="creation-writing-purpose" value={writingProfile.purpose}
              maxLength={WRITING_FIELD_LIMITS.purpose} placeholder="希望读者了解、学会或决定什么"
              onChange={(event) => patchWritingProfile({ purpose: event.target.value })} />
          </div>
          <div className="creation-field" style={{ gridColumn: "1 / -1" }}>
            <label htmlFor="creation-writing-requirements">额外要求</label>
            <Input.TextArea id="creation-writing-requirements" value={writingProfile.requirements}
              rows={3} maxLength={WRITING_FIELD_LIMITS.requirements}
              placeholder="如保留术语、避免营销话术、结尾附行动清单"
              onChange={(event) => patchWritingProfile({ requirements: event.target.value })} />
          </div>
        </>
      )}
      <div className="creation-field">
        <label htmlFor="creation-words">内容长度</label>
        <div className="creation-field-row">
          {contentType === "sticker" ? (
            <Select
              id="creation-words"
              value={stickerWords}
              onChange={setStickerWords}
              options={[
                "200 字以内",
                "300 字以内",
                "400 字以内",
                "500 字以内",
                "800 字以内",
                "1000 字以内",
              ].map((value) => ({ value, label: value }))}
            />
          ) : (
            <>
              <Select
                id="creation-words"
                value={customWords ? "custom" : words}
                onChange={(value: string) => {
                  setCustomWords(value === "custom");
                  if (value !== "custom") setWords(value);
                }}
                options={[
                  ...["600 字", "800 字", "1200 字", "2000 字", "3000 字"].map((value) => ({
                    value,
                    label: value,
                  })),
                  { value: "custom", label: "自定义" },
                ]}
              />
              {customWords && (
                <Input
                  aria-label="自定义字数"
                  type="number"
                  min={200}
                  max={5000}
                  step={100}
                  value={words.replace(/\s*字$/, "")}
                  onChange={(event) => setWords(event.target.value ? `${event.target.value} 字` : "")}
                  onBlur={() => setWords(`${normalizeWordCount(words)} 字`)}
                  suffix="字"
                />
              )}
            </>
          )}
        </div>
        {contentType === "article" && (
          <span className="text-xs text-muted-foreground">支持 200–5000 字；实际长度以生成结果为准。</span>
        )}
      </div>
      <div className="creation-field">
        <label>写作增强</label>
        <div className="creation-field-row">
          <Switch checked={useWritingSkill} onChange={setUseWritingSkill} />
          <span className="text-xs text-muted-foreground">
            使用公众号写作 Skill 规则
          </span>
        </div>
        {contentType === "article" && useWritingSkill && (
          <Select
            value={writingSkillKey}
            onChange={setWritingSkillKey}
            placeholder={
              writingSkills.length ? "选择写作 Skill" : "尚未安装写作 Skill"
            }
            options={writingSkills.map((skill) => ({
              value: skill.key,
              label: `${skill.name} · v${skill.version}`,
            }))}
          />
        )}
      </div>
      {contentType === "article" && (
        <div className="creation-field">
          <label>热点联网补全</label>
          <div className="creation-field-row">
            <Switch checked={searchEnrich} onChange={setSearchEnrich} />
            <span className="text-xs text-muted-foreground">
              生成前搜索并补充事件背景、关键数据和最新进展
            </span>
          </div>
        </div>
      )}
      <div className="creation-field">
        <label>排版方式</label>
        <Radio.Group
          value={layoutMode}
          onChange={(event) =>
            setLayoutMode(event.target.value === "fixed" ? "fixed" : "auto")
          }
          options={[
            { label: "自动排版", value: "auto" },
            { label: "固定排版", value: "fixed" },
          ]}
        />
        {contentType === "article" && layoutMode === "auto" && (
          <Select
            value={layoutSkillKey}
            onChange={setLayoutSkillKey}
            placeholder={
              layoutSkills.length ? "选择排版 Skill" : "尚未安装排版 Skill"
            }
            options={layoutSkills.map((skill) => ({
              value: skill.key,
              label: `${skill.name} · v${skill.version}`,
            }))}
          />
        )}
      </div>
      <div className="creation-field">
        <label htmlFor="creation-prompt">提示词套件</label>
        <div className="creation-field-row">
          <Select
            id="creation-prompt"
            value={promptSetId}
            onChange={usePromptSet}
            options={promptSets.map((item) => ({
              value: item.id,
              label: item.name,
            }))}
          />
          <Button
            aria-label="提示词管理"
            icon={<GearIcon />}
            onClick={openPromptMgr}
          />
        </div>
      </div>
    </div>
  );
}
