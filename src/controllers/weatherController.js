/**
 * Controller de clima: consulta o WeatherModel (Open-Meteo) e publica o
 * resultado estruturado no HUD via WebSocket (widget visual).
 */
export function createWeatherController({ weatherModel, hub }) {
  return {
    async consultarClima(args = {}) {
      try {
        const cidade = String(args.cidade || args.city || args.local || '').trim() || undefined;
        const data = await weatherModel.getWeather(cidade);

        // Widget do HUD: envia dados estruturados para todos os clientes.
        hub?.broadcast({
          jarvisWeather: {
            city: data.city,
            country: data.country,
            temperature: data.temperature,
            feelsLike: data.feelsLike,
            humidity: data.humidity,
            windKmh: data.windKmh,
            condition: data.condition,
            icon: data.icon,
            daily: data.daily,
            fetchedAt: data.fetchedAt
          }
        });

        const hoje = data.daily?.[0];
        const extra = hoje
          ? ` Hoje: mínima de ${hoje.tMin}° e máxima de ${hoje.tMax}°, ${hoje.icon} ${hoje.label.toLowerCase()}.`
          : '';
        return {
          success: true,
          action: 'consultar_clima',
          city: data.city,
          temperature: data.temperature,
          feelsLike: data.feelsLike,
          humidity: data.humidity,
          windKmh: data.windKmh,
          condition: data.condition,
          icon: data.icon,
          daily: data.daily,
          message: `${data.city}: ${data.temperature}°C, ${data.condition.toLowerCase()}, sensação de ${data.feelsLike}°C, umidade de ${data.humidity}%.${extra}`
        };
      } catch (err) {
        return { success: false, action: 'consultar_clima', error: err.message || String(err) };
      }
    }
  };
}
