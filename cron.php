<?php
/**
 * josraestadisticas - Actualización diaria del catálogo de PrestaShop.
 * La ejecuta el cron de FacturaScripts si está activo. No hace nada si
 * la actualización automática está desactivada o falta la conexión.
 *
 * @author josra
 */
require_once 'plugins/josraestadisticas/extras/jest_tools.php';

class josraestadisticas_cron
{
    public function __construct()
    {
        $tools = new jest_tools();
        $cfg = $tools->config();

        $upd = $tools->check_update();
        if ($upd['available']) {
            echo "\nEstadísticas de ventas: hay una versión nueva (" . $upd['remote'] . "), tienes la " . $upd['local'] . ".";
        }

        if ($cfg['jest_auto_sync'] !== '1') {
            echo "\nCatálogo de PrestaShop: actualización automática desactivada.";
            return;
        }
        if (trim($cfg['jest_ps_url']) === '' || trim($cfg['jest_ps_key']) === '') {
            echo "\nCatálogo de PrestaShop: falta la URL o la clave del webservice, no se actualiza.";
            return;
        }
        if ($cfg['jest_last_sync'] !== '' && (time() - strtotime($cfg['jest_last_sync'])) < 20 * 3600) {
            echo "\nCatálogo de PrestaShop: ya se actualizó hace menos de 20 horas.";
            return;
        }

        echo "\nActualizando el catálogo de PrestaShop...";
        try {
            $r = $tools->sync();
            echo " " . $r['referencias'] . " referencias (" . $r['nuevas'] . " nuevas) en " . $r['segundos'] . " s.";
        } catch (Exception $e) {
            $tools->set('jest_last_result', json_encode(['error' => $e->getMessage(), 'fecha' => date('d-m-Y H:i')]));
            echo "\nERROR al actualizar el catálogo: " . $e->getMessage();
        }
    }
}

new josraestadisticas_cron();
