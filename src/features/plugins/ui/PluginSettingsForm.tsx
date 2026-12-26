import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { AppTextInput } from '@/shared/ui/AppTextInput';
import { Switch } from 'react-native-paper';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import type { PluginPlatformRuntime } from '@/engine/plugins/platform';
import { validateSettingValue } from '@/engine/plugins/storage';
import type { PluginSettingField } from '@/engine/plugins/types';
import { radius, spacing } from '@/shared/theme/theme';

type PluginSettingsFormProps = {
  platform: PluginPlatformRuntime;
  pluginId: string;
  fields: PluginSettingField[];
};

function fieldText(
  field: PluginSettingField,
  value: unknown,
  draft: string | undefined
): string {
  if (draft !== undefined) {
    return draft;
  }

  if (field.type === 'string') {
    return typeof value === 'string' ? value : '';
  }

  if (field.type === 'number') {
    return typeof value === 'number' ? String(value) : '';
  }

  return '';
}

/**
 * Renders the plugin's declared settings schema. Values are written through the
 * registry, which validates the key and type against the manifest; a plugin can
 * never receive undeclared settings through this form.
 */
export function PluginSettingsForm({
  platform,
  pluginId,
  fields,
}: PluginSettingsFormProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [textDrafts, setTextDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const pluginIdRef = useRef(pluginId);
  const saveQueuesRef = useRef<Record<string, Promise<void>>>({});

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    pluginIdRef.current = pluginId;
    saveQueuesRef.current = {};

    void (async () => {
      try {
        const stored = await platform.registry.getSettings(pluginId);

        if (active) {
          setValues(stored);
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Could not load plugin settings.'
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [platform, pluginId]);

  function save(field: PluginSettingField, raw: unknown, requestText?: string): Promise<void> {
    const validation = validateSettingValue(field, raw);

    if (!validation.ok) {
      setError(validation.error);
      setNotice(null);
      return Promise.resolve();
    }

    const requestPluginId = pluginId;
    const previousTask = saveQueuesRef.current[field.key] ?? Promise.resolve();

    const nextTask = previousTask
      .catch(() => undefined)
      .then(async () => {
        try {
          await platform.registry.setSetting(
            requestPluginId,
            field.key,
            validation.value
          );

          if (
            !mountedRef.current ||
            pluginIdRef.current !== requestPluginId
          ) {
            return;
          }

          setValues((current) => ({
            ...current,
            [field.key]: validation.value,
          }));
          setTextDrafts((current) => {
            if (
              requestText === undefined ||
              current[field.key] !== requestText
            ) {
              return current;
            }

            const { [field.key]: _removed, ...rest } = current;
            return rest;
          });
          setError(null);
          setNotice(`${field.label} saved.`);
        } catch (saveError) {
          if (
            !mountedRef.current ||
            pluginIdRef.current !== requestPluginId
          ) {
            return;
          }

          setTextDrafts((current) => {
            if (
              requestText === undefined ||
              current[field.key] !== requestText
            ) {
              return current;
            }

            const { [field.key]: _removed, ...rest } = current;
            return rest;
          });
          setError(
            saveError instanceof Error
              ? saveError.message
              : 'Could not save the setting.'
          );
          setNotice(null);
        }
      });

    saveQueuesRef.current[field.key] = nextTask;
    return nextTask;
  }

  if (fields.length === 0) {
    return (
      <AppText style={styles.empty}>
        This plugin does not expose any settings.
      </AppText>
    );
  }

  if (loading) {
    return <AppText style={styles.empty}>Loading settings…</AppText>;
  }

  return (
    <View style={styles.form}>
      {fields.map((field) => {
        const value = values[field.key];
        const disabled = !['installed', 'disabled', 'running'].includes(
          platform.registry.getRecord(pluginId)?.status ?? ''
        );

        return (
          <View key={field.key} style={styles.field}>
            <View style={styles.fieldHeading}>
              <AppText style={styles.fieldLabel}>{field.label}</AppText>
              {field.type === 'boolean' ? (
                <Switch
                  value={value === true}
                  disabled={disabled}
                  onValueChange={(next) => {
                    void save(field, next);
                  }}
                  color={colors.accent}
                />
              ) : null}
            </View>

            {field.description ? (
              <AppText style={styles.fieldDescription}>{field.description}</AppText>
            ) : null}

            {field.type === 'string' ? (
              <AppTextInput
                value={fieldText(field, value, textDrafts[field.key])}
                editable={!disabled}
                placeholder={field.default ?? ''}
                placeholderTextColor={colors.textFaint}
                onChangeText={(text) => {
                  setTextDrafts((current) => ({
                    ...current,
                    [field.key]: text,
                  }));
                }}
                onEndEditing={() => {
                  const text = fieldText(
                    field,
                    value,
                    textDrafts[field.key]
                  );
                  void save(field, text, text);
                }}
                style={styles.input}
                autoCapitalize="none"
              />
            ) : null}

            {field.type === 'number' ? (
              <AppTextInput
                value={fieldText(field, value, textDrafts[field.key])}
                editable={!disabled}
                keyboardType="numeric"
                placeholder={
                  field.default !== undefined ? String(field.default) : ''
                }
                placeholderTextColor={colors.textFaint}
                onChangeText={(text) => {
                  setTextDrafts((current) => ({
                    ...current,
                    [field.key]: text,
                  }));
                }}
                onEndEditing={() => {
                  const text = fieldText(
                    field,
                    value,
                    textDrafts[field.key]
                  );
                  const parsed = Number(text);
                  void save(
                    field,
                    text.trim() === ''
                      ? undefined
                      : Number.isFinite(parsed)
                        ? parsed
                        : undefined,
                    text
                  );
                }}
                style={styles.input}
              />
            ) : null}

            {field.type === 'select' ? (
              <View style={styles.options}>
                {field.options.map((option) => {
                  const selected = value === option.value;

                  return (
                    <Pressable
                      key={option.value}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      disabled={disabled}
                      onPress={() => {
                        void save(field, option.value);
                      }}
                      style={({ pressed }) => [
                        styles.option,
                        selected && styles.optionSelected,
                        pressed && styles.pressed,
                      ]}
                    >
                      <AppText
                        style={[
                          styles.optionText,
                          selected && styles.optionTextSelected,
                        ]}
                      >
                        {option.label}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>
        );
      })}

      {error ? <AppText style={styles.error}>{error}</AppText> : null}
      {notice ? <AppText style={styles.notice}>{notice}</AppText> : null}
    </View>
  );
}

const makeStyles = ({ colors, glass }: AppTheme) =>
  StyleSheet.create({
    form: {
      gap: spacing.md,
    },
    empty: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
    },
    field: {
      gap: spacing.xs,
    },
    fieldHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    fieldLabel: {
      flex: 1,
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    fieldDescription: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    input: {
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: glass.border,
      backgroundColor: glass.fillSoft,
      color: colors.text,
      fontSize: 14,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.sm,
    },
    options: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    option: {
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: glass.border,
      backgroundColor: glass.fillSoft,
      paddingHorizontal: spacing.md,
      paddingVertical: 7,
    },
    optionSelected: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    optionText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    optionTextSelected: {
      color: colors.accent,
    },
    error: {
      color: colors.danger,
      fontSize: 12,
      lineHeight: 17,
    },
    notice: {
      color: colors.success,
      fontSize: 12,
      lineHeight: 17,
    },
    pressed: {
      opacity: 0.78,
    },
  });
