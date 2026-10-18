import React, { useEffect, useMemo, useState } from 'react';
import {
ActivityIndicator,
Pressable,
ScrollView,
StyleSheet,
Text,
TextInput,
View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { useBotStore } from '@/store/useBotStore';
import { platformAlert } from '@/lib/platformAlert';

const showMessage = (title: string, message: string) => {
  platformAlert(title, message);
};

export default function BotFatherScreen() {
  const { colors } = useAppTheme();
  const bots = useBotStore((state) => state.bots);
  const isLoading = useBotStore((state) => state.isLoading);
  const fetchBots = useBotStore((state) => state.fetchBots);
  const createBot = useBotStore((state) => state.createBot);
  const addCommand = useBotStore((state) => state.addCommand);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [description, setDescription] = useState('');
  const [selectedBotId, setSelectedBotId] = useState<string | null>(null);
  const [command, setCommand] = useState('start');
  const [commandDescription, setCommandDescription] = useState('Запуск бота');
  const [response, setResponse] = useState('Привет! Я новый бот.');
  const [isCreatingBot, setIsCreatingBot] = useState(false);
  const [isSavingCommand, setIsSavingCommand] = useState(false);

  useEffect(() => {
    fetchBots();
  }, []);

  const selectedBot = useMemo(
    () => bots.find((bot) => bot.id === selectedBotId) || bots[0],
    [bots, selectedBotId]
  );

  const handleCreateBot = async () => {
    if (isCreatingBot) return;
    if (!name.trim() || !username.trim()) {
      showMessage('BotFather', 'Введите имя и username бота.');
      return;
    }

    setIsCreatingBot(true);
    try {
      const bot = await createBot({ name, username, description });
      if (bot) {
        setSelectedBotId(bot.id);
        setName('');
        setUsername('');
        setDescription('');
        showMessage('Бот создан', `@${bot.username} готов к настройке.`);
      } else {
        showMessage('Ошибка', 'Не удалось создать бота. Возможно, username уже занят.');
      }
    } finally {
      setIsCreatingBot(false);
    }
  };

  const handleAddCommand = async () => {
    if (!selectedBot || isSavingCommand) return;
    setIsSavingCommand(true);
    try {
      await addCommand(selectedBot.id, command, commandDescription, response);
      setCommand('');
      setCommandDescription('');
      setResponse('');
    } finally {
      setIsSavingCommand(false);
    }
  };

  const copyToken = async (token?: string) => {
    if (!token) return;
    await Clipboard.setStringAsync(token);
    showMessage('Скопировано', 'Токен бота скопирован. Не показывайте его чужим людям.');
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}> 
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} style={[styles.backButton, { backgroundColor: colors.surface }]}>
            <Ionicons name="chevron-back" size={22} color={colors.text} />
          </Pressable>
          <View style={styles.headerText}>
            <Text style={[styles.title, { color: colors.text }]}>BotFather</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Создавайте официальных ботов, команды и токены API.</Text>
          </View>
        </View>

        <View style={[styles.heroCard, { backgroundColor: colors.primary }]}> 
          <Ionicons name="sparkles" size={28} color="#FFF" />
          <Text style={styles.heroTitle}>Индустрия ботов</Text>
          <Text style={styles.heroText}>Пользователь создаёт бота, получает токен, настраивает команды и подключает webhook/API.</Text>
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}> 
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Новый бот</Text>
          <TextInput style={[styles.input, { color: colors.text, borderColor: colors.border }]} placeholder="Имя: Shop Assistant" placeholderTextColor={colors.textTertiary} value={name} onChangeText={setName} />
          <TextInput style={[styles.input, { color: colors.text, borderColor: colors.border }]} placeholder="username: shop_assistant_bot" placeholderTextColor={colors.textTertiary} value={username} onChangeText={setUsername} autoCapitalize="none" />
          <TextInput style={[styles.input, styles.multiline, { color: colors.text, borderColor: colors.border }]} placeholder="Описание бота" placeholderTextColor={colors.textTertiary} value={description} onChangeText={setDescription} multiline />
          <Pressable
            style={[styles.primaryButton, { backgroundColor: colors.primary, opacity: isCreatingBot ? 0.5 : 1 }]}
            disabled={isCreatingBot}
            onPress={handleCreateBot}
          >
            {isCreatingBot ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <>
                <Ionicons name="add-circle-outline" size={20} color="#FFF" />
                <Text style={styles.primaryButtonText}>Создать бота</Text>
              </>
            )}
          </Pressable>
        </View>

        <Text style={[styles.sectionTitle, { color: colors.text }]}>Мои боты</Text>
        {isLoading ? <ActivityIndicator color={colors.primary} /> : bots.length === 0 ? (
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Пока нет ботов. Создайте первого через форму выше.</Text>
        ) : bots.map((bot) => (
          <Pressable key={bot.id} style={[styles.botCard, { backgroundColor: colors.surface, borderColor: selectedBot?.id === bot.id ? colors.primary : colors.border }]} onPress={() => setSelectedBotId(bot.id)}>
            <View style={[styles.botAvatar, { backgroundColor: colors.primary + '22' }]}>
              <Ionicons name="hardware-chip-outline" size={24} color={colors.primary} />
            </View>
            <View style={styles.botInfo}>
              <Text style={[styles.botName, { color: colors.text }]}>{bot.name}</Text>
              <Text style={[styles.botUsername, { color: colors.primary }]}>@{bot.username}</Text>
              <Text style={[styles.botDescription, { color: colors.textSecondary }]}>{bot.description || 'Без описания'}</Text>
              <Text style={[styles.commandCount, { color: colors.textTertiary }]}>{bot.commands?.length || 0} команд</Text>
            </View>
            <Pressable style={[styles.copyButton, { borderColor: colors.border }]} onPress={() => copyToken(bot.token)}>
              <Ionicons name="key-outline" size={18} color={colors.text} />
            </Pressable>
          </Pressable>
        ))}

        {selectedBot && (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}> 
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Команды @{selectedBot.username}</Text>
            <TextInput style={[styles.input, { color: colors.text, borderColor: colors.border }]} placeholder="/start" placeholderTextColor={colors.textTertiary} value={command} onChangeText={setCommand} autoCapitalize="none" />
            <TextInput style={[styles.input, { color: colors.text, borderColor: colors.border }]} placeholder="Описание команды" placeholderTextColor={colors.textTertiary} value={commandDescription} onChangeText={setCommandDescription} />
            <TextInput style={[styles.input, styles.multiline, { color: colors.text, borderColor: colors.border }]} placeholder="Ответ бота" placeholderTextColor={colors.textTertiary} value={response} onChangeText={setResponse} multiline />
            <Pressable
              style={[styles.primaryButton, { backgroundColor: colors.primary, opacity: isSavingCommand ? 0.5 : 1 }]}
              disabled={isSavingCommand}
              onPress={handleAddCommand}
            >
              <Ionicons name="terminal-outline" size={20} color="#FFF" />
              <Text style={styles.primaryButtonText}>{isSavingCommand ? 'Сохраняем…' : 'Добавить команду'}</Text>
            </Pressable>
            {(selectedBot.commands || []).map((item) => (
              <View key={item.id} style={[styles.commandRow, { borderColor: colors.border }]}> 
                <Text style={[styles.commandName, { color: colors.primary }]}>/{item.command}</Text>
                <Text style={[styles.commandDescriptionText, { color: colors.textSecondary }]}>{item.description}</Text>
                <Text style={[styles.commandResponse, { color: colors.text }]}>{item.response}</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 20, paddingBottom: 48, maxWidth: 720, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
  backButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1 },
  title: { fontSize: 24, fontWeight: '800' },
  subtitle: { marginTop: 4, fontSize: 14, lineHeight: 20 },
  heroCard: { borderRadius: 16, padding: 16, marginBottom: 16 },
  heroTitle: { color: '#FFF', fontSize: 22, fontWeight: '800', marginTop: 10 },
  heroText: { color: 'rgba(255,255,255,0.86)', fontSize: 14, lineHeight: 20, marginTop: 6 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 22, padding: 16, marginBottom: 20 },
  sectionTitle: { fontSize: 18, fontWeight: '800', marginBottom: 12 },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, marginBottom: 10 },
  multiline: { minHeight: 82, textAlignVertical: 'top' },
  primaryButton: { borderRadius: 16, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  primaryButtonText: { color: '#FFF', fontSize: 16, fontWeight: '800' },
  emptyText: { textAlign: 'center', marginBottom: 18 },
  botCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 14, flexDirection: 'row', gap: 12, marginBottom: 12 },
  botAvatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  botInfo: { flex: 1 },
  botName: { fontSize: 16, fontWeight: '800' },
  botUsername: { fontSize: 14, fontWeight: '700', marginTop: 2 },
  botDescription: { fontSize: 13, marginTop: 4 },
  commandCount: { fontSize: 12, marginTop: 5 },
  copyButton: { width: 38, height: 38, borderRadius: 19, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  commandRow: { borderTopWidth: 1, paddingTop: 12, marginTop: 12 },
  commandName: { fontSize: 15, fontWeight: '800' },
  commandDescriptionText: { fontSize: 13, marginTop: 2 },
  commandResponse: { fontSize: 14, marginTop: 6, lineHeight: 20 },
});
